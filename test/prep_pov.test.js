import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import { tempWorkDir } from './helpers.js';
import { prepPovPrompt, syncPrepPovPrompt } from '../src_v4/stages/03_passport.js';
import { fingerprint } from '../src_v4/core/book_call.js';

const TOOL = fileURLToPath(new URL('../src_v4/tools/prep.js', import.meta.url));

const twoNarrators = {
    kind: 'fiction',
    narration: { person: 'first', tense: 'past' },
    povCharacters: [{ name: 'Sue ', gender: 'female', dossier: 'A detective.' }, { name: 'Jack', gender: 'm', dossier: 'A programmer.' }],
};
const fenced = (o) => '```json\n' + JSON.stringify(o) + '\n```';

test('the fourth request is asked only of a story several narrators tell in the first or second person', () => {
    const ru = prepPovPrompt(twoNarrators, 'ru');
    assert.match(ru, /^ЗАДАНИЕ 4/);
    // Names as the passport will save them, which is what the answer is matched against.
    assert.match(ru, /"name": "Sue",\s*"gender": "f"/);
    assert.match(prepPovPrompt({ ...twoNarrators, narration: { person: 'second' } }, 'en'), /^TASK 4/);

    assert.equal(prepPovPrompt({ ...twoNarrators, narration: { person: 'third' } }, 'ru'), null);
    assert.equal(prepPovPrompt({ ...twoNarrators, povCharacters: twoNarrators.povCharacters.slice(0, 1) }, 'ru'), null);
    assert.equal(prepPovPrompt({ ...twoNarrators, kind: 'non-fiction' }, 'ru'), null);
    assert.equal(prepPovPrompt({}, 'ru'), null);
});

test('prompt_4 follows answer_3: written, kept, and taken away with its answer', (t) => {
    const dir = tempWorkDir(t);
    const file = (name) => path.join(dir, name);
    assert.equal(syncPrepPovPrompt(dir), false, 'no passport answer yet');

    fs.writeFileSync(file('answer_3.txt'), fenced(twoNarrators));
    assert.equal(syncPrepPovPrompt(dir), true);
    const first = fs.readFileSync(file('prompt_4.txt'), 'utf-8');
    fs.writeFileSync(file('answer_4.txt'), 'the boundaries');
    assert.equal(syncPrepPovPrompt(dir), true);
    assert.equal(fs.readFileSync(file('answer_4.txt'), 'utf-8'), 'the boundaries', 'the same request keeps its answer');
    assert.equal(fs.readFileSync(file('prompt_4.txt'), 'utf-8'), first);

    // A passport answered again, now in the third person: no map, and the old
    // answer is not taken for one.
    fs.writeFileSync(file('answer_3.txt'), fenced({ ...twoNarrators, narration: { person: 'third' } }));
    assert.equal(syncPrepPovPrompt(dir), false);
    assert.ok(!fs.existsSync(file('prompt_4.txt')));
    assert.ok(!fs.existsSync(file('answer_4.txt')));
    assert.equal(fs.readdirSync(dir).filter(f => f.startsWith('answer_4.old-')).length, 1);

    // An answer that does not read changes nothing.
    fs.writeFileSync(file('answer_3.txt'), 'cut off {');
    assert.equal(syncPrepPovPrompt(dir), false);
});

test('apply puts the map into the passport and cuts the chunks on its boundaries', (t) => {
    const root = tempWorkDir(t);
    fs.mkdirSync(path.join(root, 'txt'));
    // Paragraphs of four sentences, a chunk holding several of them.
    const part = (who, opening) => [opening, ...Array.from({ length: 23 }, (_, i) => `${who} remembers detail number ${i} of that long day.`)]
        .map((line, i) => line + (i % 4 === 3 ? '\n\n' : ' ')).join('');
    const book = [
        part('Sue', 'Sue opens the story in the grey Edinburgh morning.'),
        part('Jack', 'Jack takes over on the night train south.'),
        part('Sue', 'Sue comes back to the station before the rain.'),
    ].join('') + '\n';
    fs.writeFileSync(path.join(root, 'txt', 'Book.txt'), book);
    const prep = (...args) => execFileSync(process.execPath, [TOOL, ...args], { cwd: root, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'] });
    const dir = path.join(root, 'projects', 'Book', 'prep');
    const chunks = () => JSON.parse(fs.readFileSync(path.join(root, 'projects', 'Book', 'state.json'), 'utf-8')).chunks;

    prep('init', 'txt/Book.txt', '--tokens', '200');
    prep('build', 'Book');
    assert.ok(!fs.existsSync(path.join(dir, 'prompt_4.txt')), 'built before the passport is answered');
    fs.writeFileSync(path.join(dir, 'answer_3.txt'), fenced(twoNarrators));

    // The passport applied, the fourth request is written and asked for.
    prep('apply', 'Book', '--only', 'passport');
    assert.throws(() => prep('apply', 'Book', '--only', 'pov'), (e) => /No answer to .*prompt_4\.txt/.test(e.stderr));
    assert.ok(fs.existsSync(path.join(dir, 'prompt_4.txt')));

    assert.ok(!chunks().some(c => c.original.startsWith('Jack takes over')), 'cut elsewhere before the map');
    fs.writeFileSync(path.join(dir, 'answer_4.txt'), fenced({
        povSpans: [
            { startsWith: 'Sue opens the story in the grey Edinburgh morning.', character: 'Sue' },
            { startsWith: 'Jack takes over on the night train south.', character: 'Jack' },
            { startsWith: 'Sue comes back to the station before the rain.', character: 'Sue' },
        ],
    }));
    prep('apply', 'Book', '--only', 'pov');

    const passport = JSON.parse(fs.readFileSync(path.join(root, 'projects', 'Book', 'passport.json'), 'utf-8'));
    assert.deepEqual(passport.povMap.map(s => s.character), ['Sue', 'Jack', 'Sue']);
    const after = chunks();
    for (const opening of ['Jack takes over', 'Sue comes back']) {
        assert.ok(after.some(c => c.original.startsWith(opening)), `a chunk starts at "${opening}"`);
    }
    // The same text in other chunks: the build is told, so prep still takes it.
    const build = JSON.parse(fs.readFileSync(path.join(dir, 'build.json'), 'utf-8'));
    assert.equal(build.bookFingerprint, fingerprint(after.map(c => c.original).join('\n')));
});

test('notes accepted in another book come as proposals and outlive a rebuild', async () => {
    const { seriesNotes, mergeNotes, acceptedNotes } = await import('../src_v4/core/passport.js');
    const note = (advice, extra = {}) => ({ topic: 'о чём', advice, status: 'accepted', source: 'review', ...extra });
    const here = { notes: [note('Уже  здесь', { status: 'rejected' })] };
    const other = { notes: [
        note('Женские звания согласовать'), note('уже здесь'), note('Не решена', { status: 'proposed' }),
        note('Отклонена', { status: 'rejected' }), note('С места', { from: 'цитата' }),
    ] };
    const { add, known, bounded } = seriesNotes(here, other, 'tom-1');
    assert.deepEqual(add, [{ topic: 'о чём', advice: 'Женские звания согласовать', status: 'proposed', source: 'series', book: 'tom-1' }]);
    assert.deepEqual([known, bounded], [1, 1]);
    assert.equal(acceptedNotes({ notes: add }).length, 0);

    // The model's undecided notes are replaced; those a person brought are not.
    const kept = mergeNotes([...add, note('Старая', { status: 'proposed', source: 'model' }), note('Нет', { status: 'rejected' })],
        [{ topic: '', advice: 'Новая' }]);
    assert.deepEqual(kept.map(n => [n.advice, n.source, n.book]), [['Женские звания согласовать', 'series', 'tom-1'], ['Новая', 'model', undefined]]);
});
