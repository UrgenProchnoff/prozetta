/** Translation in batches: building turns, reading answers, what is refused. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    compressRange, parseAnswer, stripMarkdown, lostLastLine, scriptAnomalies, crossDuplicates,
    buildTurn, dropUnansweredTurn, importAnswer, emptySession, reportChat, chatEstimate,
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
const answerFor = (ids, text = id => `   Перевод фрагмента ${id}, достаточно длинный, чтобы быть похожим на текст ${id}.`) =>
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

test('importAnswer refuses an answer whose chunks changed after the turn was built', () => {
    const chunks = book(3);
    const t1 = turnOf(chunks, emptySession());
    chunks[1] = { ...chunks[1], original: chunks[1].original + ' edited' };
    assert.throws(() => importAnswer({ chunks, session: t1.session, answer: answerFor([1, 2, 3]) }), /changed after it was built/);
});
