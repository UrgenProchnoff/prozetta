import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import { tempWorkDir } from './helpers.js';

const TOOL = fileURLToPath(new URL('../src_v4/tools/batch.js', import.meta.url));

/** A book of four translated chunks, the third with advice waiting, in a chat of 5000 tokens. */
function project(t) {
    const root = tempWorkDir(t);
    const dir = path.join(root, 'projects', 'Book');
    fs.mkdirSync(path.join(dir, 'batch'), { recursive: true });
    const text = 'A long enough sentence of the book. '.repeat(40);
    const chunks = [1, 2, 3, 4].map(id => ({
        original: `${id}. ${text}`, translation: `${id}. ${text}`, status: 'success',
        ...(id === 3 ? { advice: [{ key: 'k', advice: 'Say it better.' }] } : {}),
    }));
    fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ metadata: { targetLanguage: 'Russian' }, chunks }));
    fs.writeFileSync(path.join(dir, 'batch.json'), JSON.stringify({
        version: 1, epoch: 1, epochTokens: 5000, cursor: 4, redo: [],
        turns: [{ n: 1, epoch: 1, newChat: true, chunks: [1, 2, 3, 4], importedAt: '2026-12-01T00:00:00Z', result: { accepted: [1, 2, 3, 4], refused: [] } }],
    }));
    const snapshot = () => fs.readdirSync(dir, { recursive: true }).sort()
        .map(f => [f, fs.statSync(path.join(dir, f)).isFile() ? fs.readFileSync(path.join(dir, f), 'utf-8') : null]);
    const dry = (...args) => JSON.parse(execFileSync(process.execPath,
        [TOOL, 'run', 'Book', '--fix', '--via', 'api', '--provider', 'local', '--dry-run', ...args], { cwd: root, encoding: 'utf-8' }).trim().split('\n').at(-1));
    return { dry, snapshot };
}

test('a dry run says what would go, and writes nothing', (t) => {
    const { dry, snapshot } = project(t);
    const before = snapshot();

    const same = dry();
    assert.equal(same.chunks, '3');
    assert.equal(same.newChat, false);
    assert.equal(same.chat, 5000);
    assert.ok(same.sends > 5000);
    assert.equal(same.summary, null);

    // A new chat for fixes by API leaves the old one behind and does not bring
    // the book instead; the summary is asked of the old chat, whole.
    const fresh = dry('--new-chat');
    assert.equal(fresh.epoch, 2);
    assert.equal(fresh.chat, 0);
    assert.equal(fresh.seeded, false);
    // Four chunks of this book are over a thousand tokens; the one to fix goes alone.
    assert.ok(fresh.sends < same.sends);
    assert.equal(fresh.summary.epoch, 1);
    assert.ok(fresh.summary.sends > 5000);
    assert.equal(dry('--new-chat', '--no-summary').summary, null);

    assert.deepEqual(snapshot(), before);
});

test('a size given once is the book\'s for later turns', (t) => {
    const root = tempWorkDir(t);
    const dir = path.join(root, 'projects', 'Book');
    fs.mkdirSync(dir, { recursive: true });
    const text = 'A long enough sentence of the book. '.repeat(40);
    const chunks = [1, 2, 3, 4, 5, 6].map(id => ({ original: `${id}. ${text}`, status: 'pending' }));
    fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ metadata: { targetLanguage: 'Russian' }, chunks }));
    const batch = (...args) => execFileSync(process.execPath, [TOOL, ...args], { cwd: root, encoding: 'utf-8' });
    const session = () => JSON.parse(fs.readFileSync(path.join(dir, 'batch.json'), 'utf-8'));

    batch('next', 'Book', '--size', '2');
    assert.deepEqual(session().sizes, { next: 2 });
    assert.deepEqual(session().turns.at(-1).chunks, [1, 2]);

    // Built again without a size, the turn keeps the one given.
    batch('next', 'Book', '--force');
    assert.deepEqual(session().turns.at(-1).chunks, [1, 2]);
    assert.deepEqual(session().sizes, { next: 2 });

    batch('next', 'Book', '--force', '--size', '3');
    assert.deepEqual(session().turns.at(-1).chunks, [1, 2, 3]);
    assert.deepEqual(session().sizes, { next: 3 });
});

test('--same-chat goes on in a chat the estimate calls full, but not in a closed one', (t) => {
    const root = tempWorkDir(t);
    const dir = path.join(root, 'projects', 'Book');
    fs.mkdirSync(path.join(dir, 'batch'), { recursive: true });
    const text = 'A long enough sentence of the book. '.repeat(40);
    const chunks = [1, 2, 3, 4].map(id => ({ original: `${id}. ${text}`, status: 'pending', ...(id === 1 ? { translation: text, status: 'success' } : {}) }));
    fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ metadata: { targetLanguage: 'Russian' }, chunks }));
    // Within a few hundred tokens of the 850k a chat may grow to.
    fs.writeFileSync(path.join(dir, 'batch.json'), JSON.stringify({
        version: 1, epoch: 1, epochTokens: 849800, cursor: 1, redo: [],
        turns: [{ n: 1, epoch: 1, newChat: true, chunks: [1], importedAt: '2026-12-01T00:00:00Z', result: { accepted: [1], refused: [] } }],
    }));
    const batch = (...args) => execFileSync(process.execPath, [TOOL, ...args], { cwd: root, encoding: 'utf-8', stdio: 'pipe' });
    const last = () => JSON.parse(fs.readFileSync(path.join(dir, 'batch.json'), 'utf-8')).turns.at(-1);

    batch('next', 'Book');
    assert.equal(last().newChat, true);
    assert.equal(last().epoch, 2);

    batch('next', 'Book', '--force', '--same-chat');
    assert.equal(last().newChat, false);
    assert.equal(last().epoch, 1);

    assert.throws(() => batch('next', 'Book', '--force', '--same-chat', '--new-chat'), /opposite/);
    fs.writeFileSync(path.join(dir, 'batch', 'summary_1.txt'), 'Decisions.');
    assert.throws(() => batch('next', 'Book', '--force', '--same-chat'), /closed/);
});

test('drop takes a turn back to how it was before it was built, its answer set aside', (t) => {
    const root = tempWorkDir(t);
    const dir = path.join(root, 'projects', 'Book');
    fs.mkdirSync(dir, { recursive: true });
    const text = 'A long enough sentence of the book. '.repeat(40);
    const chunks = [1, 2, 3, 4].map(id => ({ original: `${id}. ${text}`, status: 'pending' }));
    fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ metadata: { targetLanguage: 'Russian' }, chunks }));
    const batch = (...args) => execFileSync(process.execPath, [TOOL, ...args], { cwd: root, encoding: 'utf-8', stdio: 'pipe' });
    const session = () => JSON.parse(fs.readFileSync(path.join(dir, 'batch.json'), 'utf-8'));
    const files = () => fs.readdirSync(path.join(dir, 'batch')).sort();

    batch('next', 'Book', '--size', '2');
    const before = session();
    batch('next', 'Book', '--force', '--size', '2');
    fs.writeFileSync(path.join(dir, 'batch', 'answer_001.txt'), 'A half-pasted answer.');
    batch('drop', 'Book');
    const after = session();
    assert.equal(after.turns.length, 0);
    assert.equal(after.epoch, 0);
    assert.equal(after.cursor, 0);
    assert.deepEqual(files(), ['dropped_answer_001.txt']);

    // The turn built next in its place is not imported with the old answer.
    batch('next', 'Book');
    assert.deepEqual(session().turns.at(-1).chunks, before.turns.at(-1).chunks);
    assert.throws(() => batch('import', 'Book'), /No answer for turn 1/);
    batch('drop', 'Book');
    assert.throws(() => batch('drop', 'Book'), /No turn to take back/);
});
