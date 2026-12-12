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

    // A new chat leaves the old one behind and brings the book so far instead;
    // the summary is asked of the old chat, whole.
    const fresh = dry('--new-chat');
    assert.equal(fresh.epoch, 2);
    assert.equal(fresh.chat, 0);
    assert.equal(fresh.seeded, true);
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
