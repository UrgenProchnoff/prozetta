/** Findings a person has closed: listed to be taken back, while there is something to take back. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outstandingFindings as glossaryOutstanding, findingKey as glossaryKey } from '../src_v4/core/glossary_review.js';
import { outstandingFindings as translationOutstanding, findingKey } from '../src_v4/core/translation_review.js';

test('a glossary finding dismissed or done leaves the open ones and can be read among the decided', () => {
    const glossary = [{ original: 'Zephyr', translation: 'Зефир', type: 'name' }, { original: 'Kestrel', translation: 'Кестрел', type: 'name' }];
    const edit = { action: 'edit', entry: 'Zephyr', fix: { translation: 'Зефира' }, problem: 'род', quote: 'q' };
    const remove = { action: 'remove', entry: 'Kestrel', problem: 'лишняя', quote: 'q' };
    const add = { action: 'add', fix: { original: 'Merlin', translation: 'Мерлин' }, problem: 'нет в списке', quote: 'q' };
    const review = { findings: [edit, remove, add], dismissed: [glossaryKey(edit)], handled: [glossaryKey(add)] };

    const { byRow, additions, decided } = glossaryOutstanding(review, glossary);
    assert.equal(byRow[0].length, 0);
    assert.equal(byRow[1].length, 1);
    assert.equal(additions.length, 0);
    assert.deepEqual(decided.map(d => [d.entry, d.closed]), [['Zephyr', 'dismissed'], ['Merlin', 'handled']]);

    // Nothing to take back once the glossary already says what was proposed.
    glossary[0].translation = 'Зефира';
    assert.deepEqual(glossaryOutstanding(review, glossary).decided.map(d => d.entry), ['Merlin']);
});

test('a translation finding marked done can be taken back while its text stands', () => {
    const f = { chunk: 0, scope: 'chunk', issue: 'style', quote: 'Он ответил сухо и сразу вышел', problem: 'сухо', advice: 'живее' };
    const review = { findings: [f], handled: [findingKey(f)] };
    const before = translationOutstanding(review, [{ translation: 'Он ответил сухо и сразу вышел.' }]);
    assert.equal(before.open.length, 0);
    assert.deepEqual(before.decided.map(d => d.closed), ['handled']);
    const after = translationOutstanding(review, [{ translation: 'Он бросил пару слов и вышел.' }]);
    assert.equal(after.decided.length, 0);
    assert.equal(after.done, 1);
});
