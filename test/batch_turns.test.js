/** Translation in batches: building turns, reading answers, what is refused. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    compressRange, parseAnswer, stripMarkdown, lostLastLine, scriptAnomalies, crossDuplicates,
    buildTurn, buildFixTurn, dropUnansweredTurn, importAnswer, emptySession, reportChat, chatEstimate,
} from '../src_v4/core/batch_turns.js';
import { emptyPassport } from '../src_v4/core/passport.js';
import { getPrompts } from '../src_v4/prompts.js';

const prompts = getPrompts('ru');
const settings = { size: 3, epochTokens: 100000, seedTokens: 100000 };
const book = n => Array.from({ length: n }, (_, i) => ({
    original: `   Chunk ${i + 1} opens here. It goes on for a while, sentence after sentence, number ${i + 1}.`,
    tokens: 20,
}));
const turnOf = (chunks, session, extra = {}) => buildTurn({
    chunks, glossary: [], passport: emptyPassport(), prompts, promptLang: 'ru', targetLang: 'русский',
    session, settings, ...extra,
});
const fixInput = (chunks, session) => ({
    chunks, glossary: [], passport: emptyPassport(), prompts, promptLang: 'ru', targetLang: 'русский', session, settings,
});
const answerFor =(ids, text = id => `   Перевод фрагмента ${id}, достаточно длинный, чтобы быть похожим на текст ${id}.`) =>
    ids.map(id => `<translate id="${id}">${text(id)}</translate>`).join('\n');

test('compressRange folds runs', () => {
    assert.equal(compressRange([9, 3, 5, 6, 7]), '3, 5–7, 9');
    assert.equal(compressRange([4]), '4');
});

test('parseAnswer: a cut-off chunk does not swallow its continuation, the later copy wins, indentation stays', () => {
    const first = '<translate id="1">   Первый</translate>\n<translate id="2">обры';
    const second = '<translate id="2">   Второй целиком</translate>\n<translate id="1">   Первый ещё раз</translate>';
    const { found, duplicates, unclosed } = parseAnswer(first + '\n' + second);
    assert.equal(found.get(2), '   Второй целиком');
    assert.equal(found.get(1), '   Первый ещё раз');
    assert.deepEqual(duplicates.map(d => d.id), [1]);
    assert.deepEqual(unclosed, []);
    assert.deepEqual(parseAnswer('<translate id="5">обры').unclosed, [5]);
});

test('stripMarkdown removes emphasis the original does not have', () => {
    assert.deepEqual(stripMarkdown('the Scotsman', 'из *Scotsman* и **так**'), { text: 'из Scotsman и так', stripped: 2 });
    assert.equal(stripMarkdown('a *meant* star', 'и *так*').stripped, 0);
});

test('lostLastLine: a dropped chapter heading is caught, a kept one and an ordinary ending are not', () => {
    const original = '   Long paragraph of text that ends the chapter, as chapters do.\n   JACK: Steaming';
    const long = 'Длинный абзац перевода, '.repeat(12);
    assert.equal(lostLastLine(original, `   ${long}`), true);
    assert.equal(lostLastLine(original, `   ${long}\n   ДЖЕК: Под парами`), false);
    assert.equal(lostLastLine('   It ends with a sentence.', `   ${long}`), false);
});

test('scriptAnomalies: a lowercase English word in Russian and a mixed-script word; names are left alone', () => {
    const { latin, mixed } = scriptAnomalies('Ты вызвала mentioned ребят и вонзило в ситуациюBои заточку в Avalon Four сегодня');
    assert.deepEqual(latin, ['mentioned']);
    assert.deepEqual(mixed, ['ситуациюBои']);
    const of = text => scriptAnomalies(text).latin;
    assert.deepEqual(of('в глубинах pamięci он искал, и чужой głos. Тихо'), ['pamięci', 'głos']);
    // A quotation, an address and a word on its own are not leftovers.
    assert.deepEqual(of('сказал он: hic et nunc, и ушёл на http://example.com потом'), []);
});

test('the review of a start of a book says it is one; that of a whole book is as it was', async () => {
    const { partOfBook } = await import('../src_v4/core/translation_review.js');
    assert.deepEqual([partOfBook(71, 214), partOfBook(230, 231), partOfBook(214, 214)], [true, false, false]);
    for (const lang of ['ru', 'en']) {
        const { system } = getPrompts(lang).translationReview;
        assert.match(system('X', true), /ПОЛНЫЙ|COMPLETE/);
        assert.match(system('X', true, { done: 71, total: 214 }), /71 (кусков из|chunks of) 214/);
        assert.doesNotMatch(system('X', true, { done: 71, total: 214 }), /ПОЛНЫЙ|COMPLETE/);
    }
});

test('crossDuplicates names the chunk that carries another one\'s text', () => {
    const nine = 'Сью смотрит на экран и думает о том, что этот день никогда не кончится, потому что всё идёт не так.';
    const ten = 'Элейн входит в зал и берёт меч, готовясь к схватке с Майком, который уже ждёт у стены.';
    const translations = new Map([[9, nine], [10, nine + ' ' + ten]]);
    const originals = new Map([[9, 'x'.repeat(nine.length)], [10, 'x'.repeat(ten.length)]]);
    const [pair] = crossDuplicates(translations, originals);
    assert.equal(pair.culprit, 10);
    assert.equal(pair.other, 9);

    // The book repeats itself — the same mail header twice — and so may the translation.
    const header = 'Mail allegedly from recruitment do not reply round peg round hole subject job offer';
    const same = new Map([[1, header + ' one'], [2, header + ' two']]);
    assert.deepEqual(crossDuplicates(new Map([[1, nine], [2, nine]]), same), []);
});

test('buildTurn: the first turn opens a chat with the instructions, the next one continues it', () => {
    const chunks = book(8);
    const t1 = turnOf(chunks, emptySession());
    assert.deepEqual(t1.turn.chunks, [1, 2, 3]);
    assert.equal(t1.turn.newChat, true);
    assert.match(t1.text, /Перевод идёт пачками/);
    assert.match(t1.text, /Переведи фрагменты 1–3\.$/);

    const imported = importAnswer({ chunks, session: t1.session, answer: answerFor([1, 2, 3]) });
    for (const [i, f] of imported.updates) chunks[i] = { ...chunks[i], ...f };
    const t2 = turnOf(chunks, imported.session);
    assert.deepEqual(t2.turn.chunks, [4, 5, 6]);
    assert.equal(t2.turn.newChat, false);
    assert.doesNotMatch(t2.text, /Перевод идёт пачками/);
});

test('buildTurn: refused chunks come first, and a full chat opens a new one seeded with the last translations', () => {
    const chunks = book(8);
    const t1 = turnOf(chunks, emptySession());
    const imported = importAnswer({ chunks, session: t1.session, answer: answerFor([1, 3]) });
    for (const [i, f] of imported.updates) chunks[i] = { ...chunks[i], ...f };
    assert.deepEqual(imported.report.refused.map(r => r.id), [2]);

    const t2 = turnOf(chunks, imported.session);
    assert.deepEqual(t2.turn.chunks, [2, 4, 5]);
    assert.match(t2.text, /переведи их заново: 2 — перевода нет в ответе/);

    const full = { ...imported.session, epochTokens: settings.epochTokens };
    const t3 = turnOf(chunks, full);
    assert.equal(t3.turn.newChat, true);
    assert.equal(t3.turn.epoch, 2);
    assert.match(t3.text, /<previous>\n<chunk id="1">[\s\S]*<translate>[\s\S]*<\/previous>/);
});

test('a new chat is seeded with the book so far, original then translation, latest first within the budget', () => {
    const chunks = book(6).map((c, i) => (i < 4
        ? { ...c, translation: `   Перевод ${i + 1}`, translationTokens: 10 } : c));
    const all = turnOf(chunks, emptySession());
    const seeded = [...all.text.matchAll(/<chunk id="(\d+)">\n<txt>[^<]*<\/txt>\n<translate>/g)].map(m => Number(m[1]));
    assert.deepEqual(seeded, [1, 2, 3, 4]);

    // Each pair costs 20 + 10 tokens: a budget of 65 holds the last two.
    const tight = turnOf(chunks, emptySession(), { settings: { ...settings, seedTokens: 65 } });
    const kept = [...tight.text.matchAll(/<chunk id="(\d+)">\n<txt>[^<]*<\/txt>\n<translate>/g)].map(m => Number(m[1]));
    assert.deepEqual(kept, [3, 4]);
});

test('a new chat opens with the last chat\'s summary of decisions, before the book so far; a continued chat does not repeat it', () => {
    const chunks = book(6).map((c, i) => (i < 3 ? { ...c, translation: `   Перевод ${i + 1}`, translationTokens: 10 } : c));
    const decisions = '- Мама Кость: Маделла, к экипажу на «ты»';
    const session = { ...emptySession(), epoch: 1, cursor: 3, turns: [{ n: 1, epoch: 1, chunks: [1, 2, 3], importedAt: 'x' }] };
    const opened = turnOf(chunks, session, { newChat: true, decisions });
    assert.equal(opened.turn.epoch, 2);
    assert.match(opened.text, /<\/book_style>|Перевод идёт пачками/);
    assert.match(opened.text, /<decisions>\n- Мама Кость: Маделла, к экипажу на «ты»\n<\/decisions>\n\n<previous>/);

    const continued = turnOf(chunks, session, { decisions });
    assert.equal(continued.turn.newChat, false);
    assert.doesNotMatch(continued.text, /<decisions>\n/);
    // No summary, no empty block.
    assert.doesNotMatch(turnOf(chunks, session, { newChat: true, decisions: '  ' }).text, /<decisions>\n/);
});

test('the answer may be asked for as a file, and what the model says it fixed goes into the history', () => {
    const chunks = book(2);
    const t1 = turnOf(chunks, emptySession(), { answerFile: n => `book_answer_00${n}.txt` });
    assert.equal(t1.turn.answerFile, 'book_answer_001.txt');
    assert.match(t1.text, /в файл book_answer_001\.txt/);

    const answer = answerFor([1, 2]) + '\n<comment id="2">исправил род глагола</comment>';
    const r = importAnswer({ chunks, session: t1.session, answer });
    assert.equal(r.updates.get(1).history.at(-1).translator_comment, 'исправил род глагола');
    assert.equal(r.updates.get(0).history.at(-1).translator_comment, undefined);
});

test('reasoning left in the chat counts towards a new chat, and the console\'s figure replaces the assumption', () => {
    const chunks = book(9);
    const r = turnOf(chunks, emptySession());
    const imported = importAnswer({ chunks, session: r.session, answer: answerFor([1, 2, 3]) });
    for (const [i, f] of imported.updates) chunks[i] = { ...chunks[i], ...f };
    // Room for one more turn of three short chunks, not for 800 tokens of reasoning on top.
    const s = { ...settings, epochTokens: imported.session.epochTokens + 600, thinkingPerTurn: 0 };
    assert.equal(chatEstimate(imported.session, s), imported.session.epochTokens);
    assert.equal(turnOf(chunks, imported.session, { settings: s }).turn.newChat, false);

    // The console says the chat is much bigger than turns and answers: the rest is reasoning.
    const reported = reportChat(imported.session, imported.session.epochTokens + 800);
    assert.equal(reported.chatReport.thinkingPerTurn, 800);
    assert.equal(chatEstimate(reported, s), imported.session.epochTokens + 800);
    assert.equal(turnOf(chunks, reported, { settings: s }).turn.newChat, true);
});

test('dropUnansweredTurn takes a turn back as if it was never built', () => {
    const chunks = book(5);
    const t1 = turnOf(chunks, emptySession());
    assert.deepEqual(dropUnansweredTurn(t1.session), emptySession());
});

test('importAnswer: refuses a lost last line and a carried chunk, warns on Latin, strips markdown, counts the chat once', () => {
    const chunks = book(3);
    chunks[2].original = '   The last chunk of the chapter, long enough to read as a paragraph of the book.\n   SUE: Wayne’s World';
    const t1 = turnOf(chunks, emptySession());
    const long = 'Длинный абзац перевода без заголовка в конце, '.repeat(6);
    const answer = answerFor([1, 2, 3], id => ({
        1: '   Первый фрагмент, где ты вызвала mentioned ребят из *Scotsman*.',
        2: '   Второй фрагмент, переведённый честно и до конца, без чужого текста внутри.',
        3: `   ${long}`,
    }[id]));
    const r = importAnswer({ chunks, session: t1.session, answer });
    assert.deepEqual(r.report.refused, [{ id: 3, reason: { code: 'lostLastLine' } }]);
    assert.equal(r.updates.get(0).translation, '   Первый фрагмент, где ты вызвала mentioned ребят из Scotsman.');
    const warned = r.report.accepted.find(a => a.id === 1).warnings.map(w => w.code);
    assert.ok(warned.includes('latin') && warned.includes('markdownRemoved'));
    assert.equal(r.updates.get(0).history.at(-1).step, 'batch');

    const again = importAnswer({ chunks, session: r.session, answer });
    assert.equal(again.session.epochTokens, r.session.epochTokens);
});

test('a fix turn sends the queued chunks with their translation and advice, and closes the advice the way the pipeline does', () => {
    const translated = id => `   Перевод фрагмента ${id}, достаточно длинный, чтобы быть похожим на текст ${id}, и ещё немного слов сверху.`;
    const chunks = book(4).map((c, i) => ({ ...c, translation: translated(i + 1), translation_status: 'success' }));
    chunks[1].advice = [{ key: 'chunk|calque|не повезло быть тобой', advice: 'Sucks to be you — «не позавидуешь».', quote: 'не повезло быть тобой' }];
    chunks[3].advice = [{ key: 'k4', advice: 'Верни Китай в название.' }];
    const session = { ...emptySession(), epoch: 1, epochTokens: 1000 };
    assert.equal(buildFixTurn({ ...fixInput(book(2), session) }), null);

    const built = buildFixTurn(fixInput(chunks, session));
    assert.equal(built.turn.kind, 'fix');
    assert.deepEqual(built.turn.chunks, [2, 4]);
    assert.equal(built.turn.newChat, false);
    assert.equal(built.session.cursor, 0);
    assert.match(built.text, /<translate>   Перевод фрагмента 2,[^<]*<\/translate>\n<advice>\n«не повезло быть тобой» — Sucks to be you/);
    assert.match(built.text, /Исправь перевод фрагментов 2, 4 по замечаниям/);

    // Advice queued after the turn was built stays for the next one.
    chunks[1].advice.push({ key: 'later', advice: 'Ещё одно замечание.' });
    const answer = answerFor([2, 4], id => translated(id).replace('немного слов', 'немного других слов'))
        + '\n<comment id="2">Заменил кальку.</comment>';
    const r = importAnswer({ chunks, session: built.session, answer });
    assert.deepEqual(r.report.refused, []);
    const two = r.updates.get(1);
    assert.deepEqual(two.advice.map(a => a.key), ['later']);
    assert.equal(r.updates.get(3).advice, null);
    const step = two.history.at(-1);
    assert.equal(step.step, 'advice_fix');
    assert.deepEqual(step.keys, ['chunk|calque|не повезло быть тобой']);
    assert.equal(step.translator_comment, 'Заменил кальку.');
    assert.deepEqual(r.session.redo, []);
});

test('a chat opened for fixes without the book has none in it, and translation leaves it for one that has', () => {
    const chunks = book(6).map((c, i) => (i < 4 ? { ...c, translation: `   Перевод ${i + 1}`, translationTokens: 10 } : c));
    chunks[2].advice = [{ key: 'k', advice: 'Поправь.' }];
    const open = { ...fixInput(chunks, emptySession()), newChat: true, decisions: 'Сью — на «ты».' };
    assert.match(buildFixTurn(open).text, /<previous>\n<chunk id="1">/);

    const alone = buildFixTurn({ ...open, withBook: false });
    assert.equal(alone.turn.bookless, true);
    assert.doesNotMatch(alone.text, /<previous>\n/);
    assert.match(alone.text, /<decisions>\nСью — на «ты»/);
    assert.match(alone.text, /<translate>   Перевод 3<\/translate>\n<advice>/);

    // More fixes go on in it; translation needs the book.
    const answered = { ...alone.session, turns: alone.session.turns.map(t => ({ ...t, importedAt: 'now' })) };
    assert.equal(buildFixTurn({ ...open, newChat: false, withBook: false, session: answered }).turn.newChat, false);
    const next = turnOf(chunks, answered);
    assert.equal(next.turn.newChat, true);
    assert.match(next.text, /<previous>\n<chunk id="1">/);
    assert.equal(turnOf(chunks, answered, { sameChat: true }).turn.newChat, false);
});

test('a fix is refused on a chunk edited by hand since, and warned about when it changes nothing or rewrites the chunk', () => {
    const long = id => `   Длинный перевод фрагмента ${id}: Сью смотрит на экран и думает о том, что этот день никогда не кончится, потому что всё идёт не так.`;
    const chunks = book(3).map((c, i) => ({ ...c, translation: long(i + 1), advice: [{ key: `k${i + 1}`, advice: 'Поправь.' }] }));
    const built = buildFixTurn(fixInput(chunks, { ...emptySession(), epoch: 1 }));
    chunks[2] = { ...chunks[2], translation: chunks[2].translation + ' Правка руками.' };
    const answer = answerFor([1, 2, 3], id => ({
        1: long(1),
        2: '   Совсем другой текст: Элейн входит в зал, берёт меч и готовится к схватке с Майком у стены.',
        3: long(3),
    }[id]));
    const r = importAnswer({ chunks, session: built.session, answer });
    assert.deepEqual(r.report.refused, [{ id: 1, reason: { code: 'unchanged' } }, { id: 3, reason: { code: 'edited' } }]);
    assert.ok(r.report.accepted.find(a => a.id === 2).warnings.some(w => w.code === 'rewritten'));
    assert.equal(r.updates.has(0), false);
    assert.equal(r.updates.has(2), false);

    // Unchanged with a word of why is a disagreement: taken, with a warning.
    const disagreed = importAnswer({ chunks, session: built.session, answer: answer + '\n<comment id="1">Замечание неверно: так в оригинале.</comment>' });
    assert.ok(disagreed.report.accepted.find(a => a.id === 1).warnings.some(w => w.code === 'unchanged'));

    // The next fix turn asks again: the unchanged one with its reason, the
    // hand-edited one as it now is, with no reproach.
    for (const [i, f] of r.updates) chunks[i] = { ...chunks[i], ...f };
    const next = buildFixTurn(fixInput(chunks, r.session));
    assert.deepEqual(next.turn.chunks, [1, 3]);
    assert.match(next.text, /правка этих фрагментов не принята, сделай её заново: 1 — перевод вернулся без изменений/);
    assert.doesNotMatch(next.text, /3 — /);
    assert.match(next.text, /Правка руками/);
});

test('importAnswer refuses an answer whose chunks changed after the turn was built', () => {
    const chunks = book(3);
    const t1 = turnOf(chunks, emptySession());
    chunks[1] = { ...chunks[1], original: chunks[1].original + ' edited' };
    assert.throws(() => importAnswer({ chunks, session: t1.session, answer: answerFor([1, 2, 3]) }), /changed after it was built/);
});

const words = [
    { original: 'Golem', translation: 'Голем', type: 'name', gender: 'm', notes: 'страж ворот' },
    { original: 'Golemem', translation: 'Голем', type: 'name', notes: '= Golem' },
    { original: 'Stary', translation: 'Старик', type: 'name', notes: '= Golem' },
    { original: 'genoczytnik', translation: 'геночитчик', type: 'term', notes: 'прибор' },
    { original: 'genoczytniki', translation: 'геночитчик', type: 'term', notes: 'прибор' },
];
const polish = () => ['Golem stoi. Genoczytniki.', 'Widzi Golema i Golemem.', 'Golem śpi.', 'Golem wstaje.']
    .map((text, i) => ({ original: `   ${text} Zdanie numer ${i + 1}.`, tokens: 20 }));
const wholeSettings = { ...settings, size: 2, wholeGlossary: true };
const distinct = ['   Голем стоит. Геночитчики. Предложение номер один.', '   Видит обоих сразу. Второе предложение.',
    '   Голем спит. Третье.', '   Голем встаёт. Четвёртое.'];
const answered = (built, chunks) => {
    const r = importAnswer({ chunks, session: built.session, answer: answerFor(built.turn.chunks, id => distinct[id - 1]) });
    for (const [i, f] of r.updates) chunks[i] = { ...chunks[i], ...f };
    return r.session;
};

test('whole glossary: a line per word at the head, one reminder without notes a turn, changed lines later', () => {
    const chunks = polish();
    const t1 = turnOf(chunks, emptySession(), { glossary: words, settings: wholeSettings });
    assert.match(t1.text, /<glossary>\nGolem \/ Stary -> Голем \/ Старик \(муж\) — страж ворот\ngenoczytnik -> геночитчик — прибор\n<\/glossary>/);
    assert.match(t1.text, /<ctx>Golem \/ Golemem -> Голем \(муж\)\ngenoczytniki -> геночитчик<\/ctx>\n\n<chunk id="1">\n<txt>/);
    assert.equal(t1.text.match(/<ctx>Golem/g).length, 1);

    const session = answered(t1, chunks);
    const same = turnOf(chunks, session, { glossary: words, settings: wholeSettings });
    assert.equal(same.turn.newChat, false);
    assert.doesNotMatch(same.text, /<glossary>/);
    assert.match(same.text, /^<ctx>Golem -> Голем \(муж\)<\/ctx>/);

    const edited = words.map(w => (w.original === 'Golem' ? { ...w, notes: 'страж моста' } : w));
    const t2 = turnOf(chunks, session, { glossary: edited, settings: wholeSettings });
    assert.match(t2.text, /^<glossary>\nGolem \/ Stary -> [^\n]*страж моста\n<\/glossary>\n\n<ctx>/);
    // Taken back, the turn takes what it told the chat with it.
    assert.match(turnOf(chunks, dropUnansweredTurn(t2.session), { glossary: edited, settings: wholeSettings }).text, /^<glossary>/);
});

test('whole glossary: a chat keeps the way it was opened, and one it does not fit in gets hints', () => {
    const chunks = polish();
    const perChunk = answered(turnOf(chunks, emptySession(), { glossary: words, settings: { ...wholeSettings, wholeGlossary: false } }), chunks);
    assert.match(turnOf(chunks, perChunk, { glossary: words, settings: wholeSettings }).text, /^<chunk id="3">\n<ctx>Golem -> Голем \(муж\) — страж ворот/);
    const other = polish();
    const whole = answered(turnOf(other, emptySession(), { glossary: words, settings: wholeSettings }), other);
    assert.match(turnOf(other, whole, { glossary: words, settings: { ...wholeSettings, wholeGlossary: false } }).text, /^<ctx>/);

    const small = turnOf(polish(), emptySession(), { glossary: words, settings: { ...wholeSettings, epochTokens: 40 } });
    assert.doesNotMatch(small.text, /<glossary>\n/);
    assert.match(small.text, /<chunk id="1">\n<ctx>/);
});

test('whole glossary: fixes in such a chat get the reminder, fixes without the book keep full hints', () => {
    const chunks = polish().map((c, i) => ({ ...c, translation: `   Перевод ${i + 1}`, translationTokens: 10 }));
    chunks[0].advice = [{ key: 'k', advice: 'Поправь.' }];
    const input = { ...fixInput(chunks, emptySession()), glossary: words, settings: wholeSettings };
    const withBook = buildFixTurn(input).text;
    assert.match(withBook, /<glossary>\nGolem/);
    assert.match(withBook, /<chunk id="1">\n<txt>/);
    const alone = buildFixTurn({ ...input, withBook: false });
    assert.doesNotMatch(alone.text, /<glossary>\n/);
    assert.match(alone.text, /<chunk id="1">\n<ctx>Golem -> Голем \(муж\) — страж ворот/);
});

const noted = (notes, characters = []) => ({ ...emptyPassport(), register: 'сухо', characters,
    notes: notes.map(n => ({ topic: '', status: 'accepted', source: 'hand', ...(typeof n === 'string' ? { advice: n } : n) })) });
const mira = (dossier) => ({ name: 'Mira', gender: 'f', dossier });

test('passport: an open chat is told what changed, once, and what no longer holds', () => {
    const chunks = book(12);
    const first = noted(['Без калек.', 'Звания согласовать.'], [mira('Врач.'), { name: 'Tom', gender: 'm', dossier: 'Пилот.' }]);
    const t1 = turnOf(chunks, emptySession(), { passport: first });
    assert.match(t1.text, /<book_style>[\s\S]*Без калек[\s\S]*Врач/);
    const step = (built) => answered(built, chunks);
    const session = step(t1);
    assert.doesNotMatch(turnOf(chunks, session, { passport: first }).text, /book_style/);

    const second = noted(['Без калек.', 'Ты, не вы.'], [mira('Хирург.')]);
    const t2 = turnOf(chunks, session, { passport: second });
    assert.equal(t2.turn.newChat, false);
    const said = /^<book_style>\n([\s\S]*?)\n<\/book_style>\n\n<chunk id="4">/.exec(t2.text)[1];
    assert.match(said, /^Изменилось[^\n]*\nЗаметки к этой книге:\n- Ты, не вы\.\nПерсонажи книги \(досье\):\n- Mira \(женщина\): Хирург\.\nБольше не действует[^\n]*\n- Звания согласовать\.$/);
    // Taken back, the turn takes what it told the chat with it.
    assert.match(turnOf(chunks, dropUnansweredTurn(t2.session), { passport: second }).text, /^<book_style>/);
    const after = step(t2);
    assert.doesNotMatch(turnOf(chunks, after, { passport: second }).text, /book_style/);
    // Accepted again, a withdrawn note is news once more.
    assert.match(turnOf(chunks, after, { passport: noted(['Без калек.', 'Ты, не вы.', 'Звания согласовать.'], [mira('Хирург.')]) }).text, /- Звания согласовать\.\n<\/book_style>/);
});

test('passport: a note given a boundary leaves the book for its chunks; a new chat and one with no record are told nothing apart', () => {
    const chunks = book(6);
    const session = answered(turnOf(chunks, emptySession(), { passport: noted(['Она — Кристал.']) }), chunks);
    const bounded = noted([{ advice: 'Она — Кристал.', place: { first: 4, last: 5, from: { found: true, chunk: 4, cut: false }, until: null } }]);
    const text = turnOf(chunks, session, { passport: bounded }).text;
    assert.match(text, /^<book_style>\nБольше не действует - кроме фрагментов[^\n]*\n- Она — Кристал\.\n<\/book_style>/);
    // Chunk 5, which the note reaches, has it; chunk 4 before it does not.
    assert.match(text, /<chunk id="5">\n<ctx><\/ctx>\n<style>[^<]*Она — Кристал/);
    assert.equal(text.match(/Она — Кристал/g).length, 3);

    const changed = noted(['Другое.']);
    const fresh = turnOf(chunks, session, { passport: changed, newChat: true });
    assert.equal(fresh.text.match(/<book_style>\n/g).length, 1);
    assert.doesNotMatch(fresh.text, /Изменилось/);
    const old = { ...session, turns: session.turns.map(({ style, ...t }) => t) };
    assert.doesNotMatch(turnOf(chunks, old, { passport: changed }).text, /book_style/);

    // A fix turn in the same chat brings the change as well.
    chunks[0].advice = [{ key: 'k', advice: 'Поправь.' }];
    assert.match(buildFixTurn({ ...fixInput(chunks, session), passport: changed }).text, /^<book_style>\nИзменилось/);
});
