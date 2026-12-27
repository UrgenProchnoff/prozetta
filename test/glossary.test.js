import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { cheatSheet, contradictedNames } from '../src_v4/core/cheat_sheet.js';
import { linkTarget, resolveLinks, fullerForm, MAX_NOTE_CHARS } from '../src_v4/core/glossary_links.js';
import { wholeWordRegex, nameRegex, entryRegex, countOccurrences } from '../src_v4/core/text_stats.js';

const name = (original, translation, extra = {}) => ({ original, translation, type: 'name', ...extra });
const term = (original, translation, extra = {}) => ({ original, translation, type: 'term', ...extra });

// --- finding an entry in text ---

test('a term is matched as a whole word, in any case', () => {
    assert.equal(countOccurrences('We noticed the ICE. Ice again; ice-cold.', term('ICE', 'ЛЁД')), 3);
    assert.equal(entryRegex(term('M', 'М')).test('a memory of Mars'), false);
});

test('a term wrapped across a line break is still found', () => {
    assert.equal(wholeWordRegex('Modelview Matrix').test('the Modelview\nMatrix was wrong'), true);
});

test('a name is matched with its case, so the word it is spelled like does not fire', () => {
    const face = nameRegex('Face');
    assert.equal('Her face fell. Then Face spoke, and FACE answered.'.match(face).length, 2);
});

test('a name with an article matches the article in either case', () => {
    const re = nameRegex('The Advocate');
    assert.equal('The Advocate and the Advocate, but not the advocate.'.match(re).length, 2);
});

test('text without spaces between words is matched as a substring', () => {
    assert.equal(entryRegex(name('太郎', 'Таро')).test('今日は太郎が来た'), true);
});

// --- links between forms of one name ---

test('linkTarget reads "= Name" and nothing else as a link', () => {
    assert.equal(linkTarget('= Maria Johnson'), 'Maria Johnson');
    assert.equal(linkTarget('  =Maria  '), 'Maria');
    assert.equal(linkTarget('sister of Maria'), null);
    assert.equal(linkTarget(''), null);
});

test('resolveLinks points a clone at its prime, by original or by translation', () => {
    const glossary = [
        name('Maria Johnson', 'Мария Джонсон'),
        name('Johnson', 'Джонсон', { notes: '= Maria Johnson' }),
        name('Masha', 'Маша', { notes: '= Мария Джонсон' }),
    ];
    assert.deepEqual(resolveLinks(glossary), { prime: [null, 0, 0], broken: [] });
});

test('resolveLinks reports every kind of link that leads nowhere', () => {
    const glossary = [
        name('A', 'А', { notes: '= Nobody' }),            // missing
        name('B', 'Б', { notes: '= B' }),                 // self
        name('Smith', 'Смит'), name('Smith', 'Смит'),
        name('C', 'В', { notes: '= Smith' }),             // ambiguous
        name('D', 'Г', { notes: '= C' }),                 // chain
        term('gizmo', 'штуковина', { notes: '= Smith' }), // not a name
    ];
    const { prime, broken } = resolveLinks(glossary);
    assert.deepEqual(prime, glossary.map(() => null));
    assert.deepEqual(broken.map(b => [b.index, b.reason]),
        [[0, 'missing'], [1, 'self'], [4, 'ambiguous'], [5, 'chain'], [6, 'notName']]);
});

test('fullerForm says which of two forms of a name is the full one', () => {
    assert.equal(fullerForm('Johnson', 'Maria Johnson'), 'b');
    assert.equal(fullerForm('Maria Johnson', 'Maria'), 'a');
    assert.equal(fullerForm('Ms Johnson', 'Johnson'), 'either');
    assert.equal(fullerForm('Maria', 'Elaine'), null);
});

// --- the cheat sheet ---

test('contradictedNames flags a bare name whose gender a fuller form disputes', () => {
    const glossary = [
        name('Smith', 'Смит', { gender: 'm' }),
        name('Sue Smith', 'Сью Смит', { gender: 'f' }),
        name('Kay', 'Кей', { gender: 'f' }),
        name('Kay Coolidge', 'Кей Кулидж', { gender: 'f' }),
    ];
    assert.deepEqual([...contradictedNames(glossary)], ['smith']);
});

test('contradictedNames ignores a clone: its own gender is never sent', () => {
    const glossary = [
        name('Sue Smith', 'Сью Смит', { gender: 'f' }),
        name('Smith', 'Смит', { gender: 'm', notes: '= Sue Smith' }),
    ];
    const { prime } = resolveLinks(glossary);
    assert.equal(contradictedNames(glossary, prime).size, 0);
});

test('the cheat sheet lists only what the chunk mentions, with gender and note for people', () => {
    const glossary = [
        name('Elaine', 'Элейн', { gender: 'f', notes: 'главная героиня' }),
        term('Scavenger', 'Падальщик', { gender: 'm' }),
        term('ICE', 'ЛЁД'),
    ];
    assert.equal(cheatSheet('Elaine noticed the Scavenger.', glossary),
        'Elaine -> Элейн (жен) — главная героиня\nScavenger -> Падальщик');
    assert.equal(cheatSheet('Nothing of note.', glossary), '');
});

test('forms of one person share a line that speaks with the prime\'s gender and note', () => {
    const glossary = [
        name('Maria Johnson', 'Мария Джонсон', { gender: 'f', notes: 'детектив' }),
        name('Johnson', 'Джонсон', { gender: 'm', notes: '= Maria Johnson' }),
    ];
    const { prime } = resolveLinks(glossary);

    assert.equal(cheatSheet('Maria Johnson came in.', glossary, new Set(), prime),
        'Maria Johnson / Johnson -> Мария Джонсон / Джонсон (жен) — детектив');
    // A chunk that says only the surname still learns who she is.
    assert.equal(cheatSheet('Johnson came in.', glossary, new Set(), prime),
        'Johnson -> Джонсон (жен) — детектив');
});

test('a contradicted name travels without a gender, and a long note is cut', () => {
    const glossary = [
        name('Smith', 'Смит', { gender: 'm', notes: 'x'.repeat(MAX_NOTE_CHARS + 30) }),
        name('Sue Smith', 'Сью Смит', { gender: 'f' }),
    ];
    const line = cheatSheet('Smith left.', glossary, contradictedNames(glossary));
    assert.equal(line, `Smith -> Смит — ${'x'.repeat(MAX_NOTE_CHARS)}…`);
});

test('a link that resolved to nothing is not sent as a note', () => {
    const glossary = [name('Johnson', 'Джонсон', { gender: 'f', notes: '= Nobody' })];
    assert.equal(cheatSheet('Johnson came in.', glossary, new Set(), resolveLinks(glossary).prime),
        'Johnson -> Джонсон (жен)');
});

test('a review against the earlier book of a series checks its quotes there, and everything else against this book', async (t) => {
    const { ProjectState } = await import('../src_v4/core/state_manager.js');
    const { applyGlossaryReview } = await import('../src_v4/stages/04_glossary_review.js');
    const { tempWorkDir, silenceConsole } = await import('./helpers.js');
    silenceConsole();
    const state = new ProjectState(tempWorkDir(t), 'book');
    state.setChunks([{ original: 'Skokowiec wyszedł z nadprzestrzeni. Myrton Grunwald patrzył.', tokens: 20 }]);
    state.save();
    const glossary = [
        { original: 'Skokowiec', translation: 'Скакун', type: 'term', gender: 'm', notes: 'тип корабля' },
        { original: 'Myrton Grunwald', translation: 'Мыртон Грунвальд', type: 'name', gender: 'm', notes: 'капитан' },
        { original: 'Elohim', translation: 'Элохим', type: 'term', gender: 'n', notes: '' },
    ];
    fs.writeFileSync(state.getGlossaryPath(), JSON.stringify(glossary));
    const reference = 'Корабль был старый. Миртон Грюнвальд, уже успевший слегка набраться, осматривал Прыгуна со всех сторон.';
    const findings = [
        { action: 'edit', entry: 'Myrton Grunwald', issue: 'reference', quote: 'Миртон Грюнвальд, уже успевший слегка набраться', fix: { translation: 'Миртон Грюнвальд' } },
        { action: 'edit', entry: 'Skokowiec', issue: 'reference', quote: 'осматривал Прыгуна со всех сторон', fix: { translation: 'Прыгун' } },
        // From memory: the earlier book does not say this.
        { action: 'edit', entry: 'Elohim', issue: 'reference', quote: 'Элохимы правят Галактикой с начала времён', fix: { translation: 'Элохимы' } },
    ];
    const { review, rejected } = applyGlossaryReview(state, { findings }, { source: 'reference', reference: 'txt/one.txt', quoteText: reference });
    assert.deepEqual(review.findings.map(f => f.entry), ['Myrton Grunwald', 'Skokowiec']);
    assert.equal(rejected.badQuote, 1);
    assert.equal(review.rejectedFindings[0].entry, 'Elohim');
    assert.equal(review.reference, 'txt/one.txt');
});

test('the clean-up counts words, removes one with all its forms, and leaves a word a person settled any form of', async (t) => {
    const { glossaryWords, wordRemovals } = await import('../src_v4/core/glossary_prune.js');
    const { outstandingFindings } = await import('../src_v4/core/glossary_review.js');
    const { ProjectState } = await import('../src_v4/core/state_manager.js');
    const { applyGlossaryReview } = await import('../src_v4/stages/04_glossary_review.js');
    const { tempWorkDir, silenceConsole } = await import('./helpers.js');
    silenceConsole();
    const glossary = [
        term('Stripsowie', 'Стрипсы'),
        term('Stripsom', '«Стрипсы»'),
        name('Madello', 'Маделла', { notes: '= Madella Nox' }),
        name('Madella Nox', 'Маделла Нокс', { gender: 'f' }),
        // Translated alike, and two people.
        name('Joe', 'Джо'),
        name('Jo', 'Джо'),
        name('„Nemesis”', '«Немезида»'),
        name('Nemesis', '«Немезида»'),
        term('holo', 'голо'),
        term('hologramu', 'голо', { checked: true }),
    ];
    const words = glossaryWords(glossary);
    assert.deepEqual(words.map(w => w.members), [[0, 1], [2, 3], [4], [5], [6, 7], [8, 9]]);
    // A name goes by its main entry, wherever that stands.
    assert.equal(words[1].head, 3);

    const answer = [
        { action: 'remove', entry: 'Stripsom' }, { action: 'remove', entry: 'Stripsowie' },
        { action: 'remove', entry: 'madello' }, { action: 'remove', entry: 'Jo' },
        { action: 'remove', entry: 'holo' }, { action: 'edit', entry: 'Joe', fix: { translation: 'Джозеф' } },
        { action: 'remove', entry: 'nobody' },
    ];
    const { list, reasons } = wordRemovals(answer, glossary);
    const state = new ProjectState(tempWorkDir(t), 'book');
    state.setChunks([{ original: 'Stripsowie pili.', tokens: 20 }]);
    state.save();
    fs.writeFileSync(state.getGlossaryPath(), JSON.stringify(glossary));
    const { review, rejected } = applyGlossaryReview(state, { findings: list }, { source: 'prune', checkQuote: false, screen: () => reasons });
    assert.deepEqual(review.findings.map(f => [f.entry, f.removeForms]), [['Stripsowie', ['Stripsom']], ['Madella Nox', ['Madello']], ['Jo', undefined]]);
    assert.deepEqual([rejected.checked, rejected.notRemove, rejected.unknownEntry], [1, 1, 1]);

    // The editor is told the forms, those still there.
    const later = glossary.filter(x => x.original !== 'Madello');
    const rows = outstandingFindings(review, later).byRow.flat();
    assert.deepEqual(rows.map(f => f.removeForms), [['Stripsom'], [], undefined]);
});

test('an entry a person has checked is not changed by the next review, though it may be pointed at', async () => {
    const { verifyFindings, glossaryEvidence } = await import('../src_v4/core/glossary_review.js');
    const book = 'Madella Nox weszła. – Madello! – krzyknął Ced. Stripsowie i Stripsów. Holo zgasło.';
    const glossary = [
        name('Madella Nox', 'Маделла Нокс', { gender: 'f', checked: true }),
        name('Madello', 'Маделла'),
        term('Stripsowie', 'Стрипсы', { checked: true }),
        term('Stripsów', 'Стрипсов'),
        term('holo', 'голо', { checked: true }),
    ];
    assert.equal(glossaryEvidence(glossary, book)[0].checked, true);
    assert.equal(glossaryEvidence(glossary, book)[1].checked, undefined);

    const q = 'Madella Nox weszła';
    const raw = [
        { action: 'edit', entry: 'Madella Nox', quote: q, fix: { translation: 'Мадэлла Нокс' } },
        { action: 'remove', entry: 'holo', quote: 'Holo zgasło' },
        { action: 'merge', entry: 'Stripsowie', mergeInto: 'Stripsów', quote: 'Stripsowie i Stripsów' },
        // Points at the checked entries and leaves them as they are.
        { action: 'link', entry: 'Madello', linkTo: 'Madella Nox', quote: q },
        { action: 'edit', entry: 'Stripsów', quote: 'Stripsowie i Stripsów', fix: { translation: 'Стрипсы' } },
    ];
    const { findings, rejected } = verifyFindings(raw, glossary, book);
    assert.deepEqual(findings.map(f => `${f.action} ${f.entry}`), ['link Madello', 'edit Stripsów']);
    assert.equal(rejected.checked, 3);

    // A clone that is itself checked is not relinked either.
    const cloneChecked = glossary.map(t => (t.original === 'Madello' ? { ...t, checked: true } : t));
    assert.equal(verifyFindings([raw[3]], cloneChecked, book).rejected.checked, 1);

    // The earlier book of a series outranks the mark.
    assert.equal(verifyFindings(raw, glossary, book, { respectChecked: false }).rejected.checked, 0);
});

test('from the earlier book of a series only translation and gender are taken, and quotation marks are no difference', async () => {
    const { bindingEdit } = await import('../src_v4/core/glossary_reference.js');
    const glossary = [
        term('Wstążka', '«Ленточка»', { type: 'name' }),
        name('Everett Stone', 'Эверетт Стоун', { notes: 'Контролер, секретарь Главного контролера' }),
    ];
    const ship = bindingEdit({ action: 'edit', entry: 'wstążka', fix: { translation: 'Ленточка' } }, glossary);
    assert.deepEqual(ship.item.fix, {});
    assert.deepEqual(ship.dropped, ['quotesOnly']);
    const person = bindingEdit({ action: 'edit', entry: 'Everett Stone',
        fix: { translation: 'Эверетт Стон', gender: 'm', notes: 'Имя контролера' } }, glossary);
    assert.deepEqual(person.item.fix, { translation: 'Эверетт Стон', gender: 'm' });
    assert.deepEqual(person.dropped, ['notes']);
});

test('a glossary made over the whole book keeps one word with its forms, and only what recurs', async () => {
    const { prepGlossary, answerEntries } = await import('../src_v4/core/glossary_prep.js');
    const chunks = [
        { original: 'Myrton Grunwald wszedł. Myrtona nie było. Liga milczała.' },
        { original: 'Myrton spojrzał na stazę. Ligi nie ma.' },
        { original: 'Staza trzyma. Tip raz jeden. Hub przyszedł.' },
    ];
    const answers = {
        names: { entries: [
            { original: 'Myrton Grunwald', translation: 'Миртон Грюнвальд', gender: 'male', notes: 'капитан',
                forms: { Myrtona: 'Миртон', Myrton: 'Миртон', Myrtonowi: 'Миртон' } },
            { original: 'Liga', translation: 'Лига', forms: { Ligi: 'Лига' } },
            { original: 'Tip', translation: 'Тип', gender: 'm' },             // one chunk only
            { original: 'Nobody', translation: 'Никто' },                      // not in the text
            { original: 'Grunwald', translation: 'Грюнвальд', forms: { Myrton: 'Миртон' } },
        ] },
        terms: [
            { original: 'staza', translation: 'стазис', notes: 'поле', forms: ['stazę'] },
            { original: 'liga', translation: 'лига' },                         // a name already
        ],
    };
    const { glossary, report } = prepGlossary(answers, chunks);
    const by = Object.fromEntries(glossary.map(t => [t.original, t]));

    assert.deepEqual(by['Myrton Grunwald'], { original: 'Myrton Grunwald', translation: 'Миртон Грюнвальд', type: 'name', gender: 'm', notes: 'капитан' });
    assert.deepEqual(by.Myrtona, { original: 'Myrtona', translation: 'Миртон', type: 'name', gender: 'm', notes: '= Myrton Grunwald' });
    assert.equal(by.Ligi.notes, '= Liga');
    assert.deepEqual(by['stazę'], { original: 'stazę', translation: 'стазис', type: 'term', notes: 'поле' });
    assert.equal(by.Tip, undefined);
    assert.deepEqual(report.single, ['Tip', 'Grunwald']);
    assert.deepEqual(report.notFound, ['Nobody']);
    assert.deepEqual(report.missingForms, ['Myrtonowi (Myrton Grunwald)']);
    // A form claimed by an earlier name is not given to a later one; the later
    // one keeps what is left, if that still recurs.
    assert.ok(report.taken.includes('Myrton (Grunwald)'));
    assert.equal(by.Grunwald, undefined, 'found in one chunk only once its claimed form is gone');
    // A term spelt like a name collides with it: the matcher ignores a term's case.
    assert.ok(report.taken.includes('liga (liga)'));
    assert.equal(report.names, 2);
    assert.equal(report.terms, 1);

    assert.deepEqual(answerEntries({ entries: [{ original: ' A ', translation: '' }, { original: 'B', translation: 'Б', forms: ['B'] }] }),
        [{ original: 'B', translation: 'Б', gender: undefined, notes: undefined, forms: [], quote: undefined }]);
});

test('a translation taken from the earlier book is confirmed by its quote there', async () => {
    const { prepGlossary } = await import('../src_v4/core/glossary_prep.js');
    const chunks = [{ original: 'Gatlark leci.' }, { original: 'Gatlark stoi.' }];
    const reference = 'Корабль «Гатларк» шёл к Бездне на полной тяге.';
    const answers = {
        names: [
            { original: 'Gatlark', translation: 'Гатларк', quote: 'Корабль «Гатларк» шёл к Бездне' },
        ],
        terms: [],
    };
    assert.equal(prepGlossary(answers, chunks, { reference }).report.confirmed, 1);
    answers.names[0].quote = 'Корабль «Гатларк» летел к Бездне';
    assert.deepEqual(prepGlossary(answers, chunks, { reference }).report.unconfirmed, ['Gatlark']);
});

test('for a book translated in a chat the review drops known forms, words of one chunk and notes merely filled out', async () => {
    const { verifyFindings } = await import('../src_v4/core/glossary_review.js');
    const texts = ['Golem stoi. Widzi Golema.', 'Sonia Tulip śpi. Sonia Thant wstaje.', 'Radża przyszedł. Natem mówi.', 'Nat milczy.'];
    const glossary = [name('Golem', 'Голем', { notes: 'страж' }), name('Sonia', 'Соня', { gender: 'f' })];
    const add = (original, translation, quote, extra = {}) => ({ action: 'add', issue: 'missing', quote, fix: { original, translation, type: 'name', ...extra } });
    const raw = [
        add('Golema', 'Голем', 'Widzi Golema'),
        add('Radża', 'Раджа', 'Radża przyszedł'),
        // Met once, but "Sonia" is found in it and speaks of somebody else.
        add('Sonia Thant', 'Соня Тант', 'Sonia Thant wstaje'),
        // Once in each of its forms, twice in all.
        add('Nat', 'Нат', 'Nat milczy', { forms: ['Natem'] }),
        { action: 'edit', entry: 'Golem', issue: 'note', quote: 'Golem stoi', fix: { notes: 'Страж; стоит у ворот' } },
        { action: 'edit', entry: 'Golem', issue: 'note', quote: 'Golem stoi', fix: { notes: 'слуга' } },
        { action: 'edit', entry: 'Sonia', issue: 'note', quote: 'Sonia Tulip śpi', fix: { notes: 'пилот' } },
    ];
    const inChat = verifyFindings(raw, glossary, texts.join('\n'), { chatTexts: texts });
    assert.deepEqual(inChat.findings.map(f => f.fix.original || f.fix.notes), ['Sonia Thant', 'Nat', 'слуга']);
    assert.equal(inChat.findings[1].fix.forms, undefined);
    assert.deepEqual([inChat.rejected.knownForm, inChat.rejected.once, inChat.rejected.thinNote], [1, 1, 2]);
    // Chunk by chunk every one of them helps.
    assert.equal(verifyFindings(raw, glossary, texts.join('\n')).findings.length, raw.length);
});

test('the review prompt goes by how the book is translated, and claims nothing of how the glossary was made', async () => {
    const { getPrompts } = await import('../src_v4/prompts.js');
    for (const lang of ['ru', 'en']) {
        const { system } = getPrompts(lang).glossaryReview;
        assert.match(system('X'), /\(surface\)/);
        assert.doesNotMatch(system('X', true), /surface/);
        assert.match(system('X', true), /"forms"/);
        assert.doesNotMatch(system('X', true), /passport/i);
        assert.match(system('X', false, true), /"action": "passport", "note"/);
        for (const text of [system('X', false, true), system('X', true)]) assert.doesNotMatch(text, /пачками по 30|batches of thirty|undefined/);
    }
});

test('the review goes by the project mode, inferred for a project that has none recorded', async (t) => {
    const { ProjectState } = await import('../src_v4/core/state_manager.js');
    const { buildGlossaryReviewPrompt, applyGlossaryReview } = await import('../src_v4/stages/04_glossary_review.js');
    const { tempWorkDir, silenceConsole } = await import('./helpers.js');
    silenceConsole();
    const state = new ProjectState(tempWorkDir(t), 'book');
    state.setChunks([{ original: 'Golem stoi. Widzi Golema.', tokens: 10 }]);
    state.save();
    fs.writeFileSync(state.getGlossaryPath(), JSON.stringify([name('Golem', 'Голем')]));
    const raw = { findings: [
        { action: 'add', issue: 'surface', quote: 'Widzi Golema', fix: { original: 'Golema', translation: 'Голем', type: 'name' } },
        { action: 'edit', entry: 'Golem', issue: 'translation', quote: 'Golem stoi', fix: { translation: 'Глиняный' } },
    ] };
    const byChunk = buildGlossaryReviewPrompt(state).system;
    assert.equal(applyGlossaryReview(state, raw, {}).findings.length, 2);

    fs.mkdirSync(state.projectDir + '/prep');
    assert.notEqual(buildGlossaryReviewPrompt(state).system, byChunk);
    const { findings, rejected } = applyGlossaryReview(state, raw, {});
    assert.deepEqual([findings.length, rejected.knownForm], [1, 1]);

    state.data.metadata = { ...state.data.metadata, mode: 'chunks' };
    assert.equal(buildGlossaryReviewPrompt(state).system, byChunk);
});

test('at the head of a chat two names translated alike keep a line each', async () => {
    const { wholeGlossary } = await import('../src_v4/core/cheat_sheet.js');
    const lines = [...wholeGlossary([
        name('Robb', 'Роб', { notes: 'пилот' }), name('Robby', 'Роб', { notes: 'кок' }),
        name('Ego', 'Эго', { notes: 'корабль' }), name('„Ego”', '«Эго»'),
        term('cyte', 'цит'), term('cytes', 'цит'),
    ]).values()];
    assert.deepEqual(lines, ['Robb -> Роб — пилот', 'Robby -> Роб — кок', 'Ego -> Эго — корабль', 'cyte -> цит']);
});

test('the review compares the glossary with the passport and corrects either', async (t) => {
    const { ProjectState } = await import('../src_v4/core/state_manager.js');
    const { buildGlossaryReviewPrompt, applyGlossaryReview } = await import('../src_v4/stages/04_glossary_review.js');
    const { outstandingFindings, findingKey } = await import('../src_v4/core/glossary_review.js');
    const { applyPassportFinding } = await import('../src_v4/core/glossary_passport.js');
    const { loadPassport, savePassport } = await import('../src_v4/core/passport.js');
    const { tempWorkDir, silenceConsole } = await import('./helpers.js');
    silenceConsole();
    const state = new ProjectState(tempWorkDir(t), 'book');
    state.setChunks([{ original: 'Dreamer woke Growth. She smiled at the Golem.', tokens: 10 }]);
    state.save();
    const glossary = [name('Dreamer', 'Мечтатель'), name('Growth', 'Гроут', { checked: true })];
    fs.writeFileSync(state.getGlossaryPath(), JSON.stringify(glossary));
    const bare = buildGlossaryReviewPrompt(state);
    assert.doesNotMatch(bare.system + bare.user, /passport/i);

    const file = state.getPassportPath();
    savePassport(file, { ...loadPassport(file),
        notes: [
            { topic: 'Отказ', advice: 'Отклонённая заметка', status: 'rejected', source: 'model' },
            { topic: 'Имена', advice: 'Имена: Гроув и Сновидец.', status: 'accepted', source: 'model', from: 'Dreamer woke' },
        ],
        characters: [{ name: 'Growth', gender: 'm', dossier: 'Гроув, модуль роста' }],
    });
    const built = buildGlossaryReviewPrompt(state);
    assert.match(built.system, /"action": "passport"/);
    assert.match(built.user, /"note":1,"topic":"Имена"/);
    assert.doesNotMatch(built.user, /Отклонённая/);
    // A prompt built before the passport changed names its notes by old numbers.
    assert.throws(() => applyGlossaryReview(state, { findings: [] }, { fingerprint: bare.fingerprint }), /different version/);

    const quote = 'Dreamer woke Growth';
    const fixed = 'Имена: Гроут и Мечтатель.';
    const { findings, rejected } = applyGlossaryReview(state, { findings: [
        { action: 'passport', note: 1, problem: 'не те имена', quote, fix: { text: fixed } },
        { action: 'passport', note: 1, problem: 'ещё раз', quote, fix: { text: 'Другое' } },
        { action: 'passport', note: 2, problem: 'нет такой', quote, fix: { text: 'Другое' } },
        { action: 'passport', character: 'growth', problem: 'род', quote, fix: { text: 'Гроув, модуль роста', gender: 'f' } },
        { action: 'passport', character: 'Growth', problem: 'выдумка', quote: 'nowhere in the book', fix: { text: 'x' } },
        { action: 'edit', entry: 'Growth', issue: 'passport', problem: 'как в паспорте', quote, fix: { translation: 'Гроув' } },
    ] }, { fingerprint: built.fingerprint });
    assert.deepEqual(findings.map(f => [f.part, f.entry, f.fix]), [['note', 'Имена', { text: fixed }], ['character', 'Growth', { gender: 'f' }]]);
    assert.deepEqual([rejected.samePart, rejected.unknownPart, rejected.badQuote, rejected.checked], [1, 1, 1, 1]);

    const review = JSON.parse(fs.readFileSync(state.getGlossaryReviewPath(), 'utf-8'));
    const passport = loadPassport(file);
    assert.equal(outstandingFindings(review, glossary, '', passport).count, 2);
    const closed = outstandingFindings({ ...review, dismissed: [findingKey(findings[1])] }, glossary, '', passport);
    assert.deepEqual([closed.passport.length, closed.decided.length], [1, 1]);

    // In place: the decision on the note and its boundary are a person's.
    assert.equal(applyPassportFinding(passport, findings[0]), true);
    assert.deepEqual(passport.notes[1], { topic: 'Имена', advice: fixed, status: 'accepted', source: 'model', from: 'Dreamer woke' });
    assert.equal(outstandingFindings(review, glossary, '', passport).count, 1);
    // Changed since: the correction was to a text that is gone.
    assert.equal(applyPassportFinding(passport, findings[0]), false);
});

test('a name and a term that differ by case are two entries', async () => {
    const { verifyFindings, outstandingFindings, findingKey } = await import('../src_v4/core/glossary_review.js');
    const { glossaryFindings } = await import('../src_v4/tools/glossary_hygiene.js');
    const { planImport } = await import('../src_v4/core/glossary_import.js');
    const book = 'Crystal touched the crystal. ELAINE saw Elaine.';
    const quote = 'Crystal touched the crystal';
    const crystal = { original: 'crystal', translation: 'кристалл', type: 'term' };
    const add = (fix) => ({ action: 'add', issue: 'missing', quote, fix });
    const proposed = add(name('Crystal', 'Кристал'));

    const { findings, rejected } = verifyFindings([
        proposed, add({ original: 'Crystal', translation: 'Кристал' }), add({ ...crystal, original: 'Crystal' }), add(name('ELAINE', 'Элейн')),
    ], [crystal, name('Elaine', 'Элейн')], book);
    assert.deepEqual([findings.length, rejected.emptyFix], [1, 3]);
    assert.equal(outstandingFindings({ findings }, [crystal]).additions.length, 1);

    // Accepted: gone from the list, and each finding goes to its own row.
    const both = [crystal, name('Crystal', 'Кристал')];
    assert.equal(outstandingFindings({ findings }, both).additions.length, 0);
    const edit = (entry) => ({ action: 'edit', entry, issue: 'note', quote, fix: { notes: 'новая' } });
    const notes = verifyFindings([edit('Crystal'), edit('crystal')], both, book).findings;
    assert.deepEqual(notes.map(f => f.index), [1, 0]);
    // Dismissing one leaves the other open; the term's key is as it always was.
    assert.equal(findingKey(notes[1]), 'edit|crystal|note');
    const left = outstandingFindings({ findings: notes, dismissed: [findingKey(notes[0])] }, both).byRow;
    assert.deepEqual(left.map(row => row.length), [1, 0]);

    const marked = (glossary) => glossaryFindings(glossary, book).flat().filter(f => f.kind === 'caseDuplicate').length;
    assert.equal(marked(both), 0);
    assert.equal(marked([name('ELAINE', 'Элейн'), name('Elaine', 'Элейн')]), 2);
    assert.deepEqual(planImport([crystal], both, book).add.map(e => e.type), ['name']);
    // The same spelling is the same entry, whatever type the other book gave it.
    assert.equal(planImport([crystal], [name('crystal', 'кристалл')], book).add.length, 0);
});
