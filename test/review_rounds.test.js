/** What a review remembers of the ones before it: the decisions it tells the model, and what each round came to. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { ProjectState } from '../src_v4/core/state_manager.js';
import { buildTranslationReviewPrompt, applyTranslationReview } from '../src_v4/stages/05_translation_review.js';
import { findingKey, mostlyDismissed } from '../src_v4/core/translation_review.js';
import { getPrompts } from '../src_v4/prompts.js';
import { tempWorkDir, silenceConsole } from './helpers.js';

const TEXTS = ['Он ответил сухо и сразу вышел из каюты.', 'Она долго смотрела на звёзды и молчала.'];
const finding = (quote, problem) => ({ scope: 'chunk', issue: 'style', quote, problem, advice: 'живее' });
const A = finding('Он ответил сухо и сразу вышел', 'сухо');
const G = { scope: 'glossary', issue: 'terminology', quote: 'сразу вышел из каюты', problem: 'не каюта' };
const B = finding('Она долго смотрела на звёзды', 'штамп');

function project(t, glossary) {
    silenceConsole();
    const state = new ProjectState(tempWorkDir(t), 'book');
    state.setChunks(TEXTS.map(translation => ({ original: 'The text.', translation })));
    fs.mkdirSync(path.dirname(state.getGlossaryPath()), { recursive: true });
    fs.writeFileSync(state.getGlossaryPath(), JSON.stringify(glossary));
    return state;
}
const saved = (state) => JSON.parse(fs.readFileSync(state.getTranslationReviewPath(), 'utf-8'));
const save = (state, review) => fs.writeFileSync(state.getTranslationReviewPath(), JSON.stringify(review));

test('with nothing settled the review prompt has no word of it', (t) => {
    const state = project(t, [{ original: 'Kestrel', translation: 'Кестрел' }]);
    const { system, user, tokens } = buildTranslationReviewPrompt(state);
    assert.doesNotMatch(system + user, /dismissed|"checked"/);
    assert.equal(tokens.dismissed, 0);
    for (const lang of ['ru', 'en']) assert.match(getPrompts(lang).translationReview.system('X', true, null, true), /<dismissed>/);
});

test('a checked entry and a dismissed finding are told to the next review', (t) => {
    const state = project(t, [{ original: 'Bat', translation: 'Бата', checked: true }, { original: 'Kestrel', translation: 'Кестрел' }]);
    applyTranslationReview(state, { findings: [A, B, G] }, { model: 'm' });
    save(state, { ...saved(state), dismissed: [findingKey(A), findingKey(G)] });

    const { system, user } = buildTranslationReviewPrompt(state);
    assert.match(system, /<dismissed>/);
    assert.match(user, /\["Bat","Бата","checked"\],\["Kestrel","Кестрел"\]/);
    const told = JSON.parse(user.match(/<dismissed>(.*)<\/dismissed>/)[1]);
    // A refusal about one chunk is not told: it is about one place.
    assert.deepEqual(told, [{ issue: G.issue, quote: G.quote, problem: G.problem }]);

    // Still told a round later, when the finding itself is no longer in the file.
    applyTranslationReview(state, { findings: [B] }, { model: 'm' });
    assert.match(buildTranslationReviewPrompt(state).user, /"problem":"не каюта"/);
    // Not once the passage is gone.
    state.getChunks()[0].translation = 'Он бросил пару слов и вышел.';
    assert.doesNotMatch(buildTranslationReviewPrompt(state).user, /<dismissed>/);
});

test('a review replaced is kept with its decisions, and what it came to is counted', (t) => {
    const state = project(t, []);
    applyTranslationReview(state, { findings: [A, B] }, { model: 'm' });
    assert.deepEqual(saved(state).rounds, []);
    assert.equal(fs.existsSync(state.getReviewRoundsDir()), false);
    save(state, { ...saved(state), generatedAt: '2026-01-02T03:04:05.678Z', dismissed: [findingKey(A)] });

    applyTranslationReview(state, { findings: [B] }, { model: 'm' });
    const [round] = saved(state).rounds;
    assert.deepEqual([round.round, round.total, round.dismissed, round.done, round.open], [1, 2, 1, 0, 1]);
    assert.equal(saved(state).round, 2);
    const files = fs.readdirSync(state.getReviewRoundsDir());
    assert.deepEqual(files, ['translation_review_2026-01-02T03-04-05-678Z.json']);
    const kept = JSON.parse(fs.readFileSync(path.join(state.getReviewRoundsDir(), files[0]), 'utf-8'));
    assert.deepEqual(kept.dismissed, [findingKey(A)]);

    // An answer that is refused replaces nothing, and so keeps nothing.
    assert.throws(() => applyTranslationReview(state, { findings: [finding('такого текста в книге нет', 'x')] }, { model: 'm' }));
    assert.equal(fs.readdirSync(state.getReviewRoundsDir()).length, 1);
});

test('reviewing is said to be spent only when enough is decided and most of it turned down', () => {
    assert.equal(mostlyDismissed({ total: 39, done: 9, dismissed: 23 }), true);
    assert.equal(mostlyDismissed({ total: 16, done: 13, dismissed: 3 }), false);
    assert.equal(mostlyDismissed({ total: 3, done: 0, dismissed: 3 }), false);
    assert.equal(mostlyDismissed({ total: 60, done: 2, dismissed: 9 }), false);
});
