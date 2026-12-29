/** A glossary edit and the chunks already translated: what changed, where it lands, what is queued. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { glossaryChanges, changeReach, queueChanges, showsRendering } from '../src_v4/core/glossary_reach.js';
import { getPrompts } from '../src_v4/prompts.js';

const name = (original, translation, gender) => ({ original, translation, gender, type: 'name' });
const term = (original, translation, extra) => ({ original, translation, type: 'term', ...extra });
const words = getPrompts('ru').glossaryChange;

test('a new rendering and a new gender are changes; a note, a check, an added or removed entry are not', () => {
    const before = [term('scanner', 'датчик'), name('Zephyr', 'Зефир', 'm'), term('gone', 'был'), term('noted', 'слово'), term('blank', '')];
    const after = [term('scanner', 'сканер'), name('Zephyr', 'Зефир', 'f'), term('new', 'новый'),
        term('noted', 'слово', { notes: 'x', checked: true }), term('blank', 'пусто')];
    assert.deepEqual(glossaryChanges(before, after).map(c => [c.field, c.from, c.to]), [['translation', 'датчик', 'сканер'], ['gender', 'm', 'f']]);
    assert.deepEqual(glossaryChanges(before, before), []);
});

test('forms changed alike are one item; a name and a term of one spelling are two entries; two people are not merged', () => {
    const forms = glossaryChanges([name('Bat', 'Бата'), name('Bata', 'Бата')], [name('Bat', 'Бат'), name('Bata', 'Бат')]);
    assert.deepEqual(forms.map(c => c.entries.length), [2]);
    assert.equal(glossaryChanges([name('crystal', 'Кристал'), term('crystal', 'кристалл')], [name('crystal', 'Кристал'), term('crystal', 'хрусталь')]).length, 1);
    assert.equal(glossaryChanges([name('Ann', 'Анна', 'm'), name('Eve', 'Ева', 'm')], [name('Ann', 'Анна', 'f'), name('Eve', 'Ева', 'f')]).length, 2);
});

test('a rendering is seen in its inflected forms, and one of a choice is enough', () => {
    assert.equal(showsRendering('Он достал геносканером метку.', 'геносканер'), true);
    assert.equal(showsRendering('Он достал генодатчик.', 'геносканер'), false);
    assert.equal(showsRendering('Экая дрянь!', 'зараза / дрянь'), true);
    assert.equal(showsRendering('Спецсилы ушли.', 'Спецсилы Контроля'), false);
});

const CHUNKS = () => [
    { original: 'The scanner beeped.', translation: 'Датчик пискнул.' },
    { original: 'A Scanner again.', translation: 'Снова сканером.' },
    { original: 'No device.', translation: 'Ничего.' },
    { original: 'The scanner broke.' },
    { original: 'Two scanner\n readings.', translation: 'Два показания датчика.', advice: [{ key: 'manual|1', advice: 'своё' }] },
];

test('a change lands on the translated chunks with the word, and says where the new rendering is missing', () => {
    const [item] = changeReach([term('scanner', 'датчик')], [term('scanner', 'сканер')], CHUNKS());
    assert.deepEqual([item.chunks, item.missing], [[0, 1, 4], [0, 4]]);
    // Old and new look the same by the beginnings of words: every chunk counts.
    const alike = [{ original: 'An eltram.', translation: 'Ездолет ушёл.' }];
    assert.deepEqual(changeReach([term('eltram', 'ездолет')], [term('eltram', 'ездолёт')], alike)[0].missing, [0]);
    // A gender cannot be looked for.
    assert.equal(changeReach([name('Scanner', 'Сканер', 'm')], [name('Scanner', 'Сканер', 'f')], CHUNKS())[0].missing, null);
    // Nothing translated, nothing to say.
    assert.deepEqual(changeReach([term('scanner', 'датчик')], [term('scanner', 'сканер')], CHUNKS().map(c => ({ original: c.original }))), []);
});

test('a form the glossary does not list is found by the old rendering beside it', () => {
    const chunks = [
        { original: 'Włożył genoczytnik.', translation: 'Вставил генодатчик.' },
        { original: 'Podszedł do genoczytnika.', translation: 'Подошёл к генодатчику.' },
        { original: 'Bez genoczytnika.', translation: 'Без геносканера.' },
        { original: 'Zwykły czytnik.', translation: 'Обычный генодатчик.' },
    ];
    const [item] = changeReach([term('genoczytnik', 'генодатчик')], [term('genoczytnik', 'геносканер')], chunks);
    assert.deepEqual([item.chunks, item.missing], [[0, 1], [0, 1]]);
    // Too short a word to go by its beginning.
    assert.equal(changeReach([name('Bat', 'Бата')], [name('Bat', 'Летун')], [{ original: 'A battle.', translation: 'Батальон.' }]).length, 0);
});

test('what is picked is queued beside other advice, and a later change of the word replaces it', () => {
    const chunks = CHUNKS();
    const reach = changeReach([term('scanner', 'датчик')], [term('scanner', 'сканер')], chunks);
    assert.deepEqual(queueChanges(chunks, reach, [], words), []);
    assert.deepEqual(queueChanges(chunks, reach, [{ id: reach[0].id }], words), [0, 4]);
    assert.equal(chunks[1].advice, undefined);
    assert.equal(chunks[4].advice.length, 2);
    assert.match(chunks[0].advice[0].advice, /scanner — теперь «сканер», было «датчик»/);

    const again = changeReach([term('scanner', 'датчик')], [term('scanner', 'считыватель')], chunks);
    assert.deepEqual(queueChanges(chunks, again, [{ id: again[0].id, all: true }], words), [0, 1, 4]);
    assert.equal(chunks[0].advice.length, 1);
    assert.match(chunks[0].advice[0].advice, /«считыватель»/);
    assert.equal(chunks[4].advice.length, 2);
});
