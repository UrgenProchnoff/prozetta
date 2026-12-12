import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { sendPromptFiles } from '../src_v4/core/chat_send.js';
import { agyChat, inputLine, addUsage, contextAfter, describeUsage, splitMessage } from '../src_v4/core/agy_chat.js';

// A stand-in for agy: answers each stdin line with the events the real one
// sends — init, a step, a result with the conversation's running usage. A
// prompt containing FAIL ends its turn with an error, as a refused turn does.
// A message carried in files is read as the real agent reads it, with a
// read_file step per file — all but the last when FAKE_SKIP_LAST is set — and
// answered with the size of what was read.
function fakeAgy() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-agy-'));
    const bin = path.join(dir, 'agy');
    fs.writeFileSync(bin, `#!/usr/bin/env node
const args = process.argv.slice(2);
const out = (e) => process.stdout.write(JSON.stringify(e) + '\\n');
const id = args.includes('--conversation') ? args[args.indexOf('--conversation') + 1] : 'conv-' + process.hrtime.bigint();
let input = '';
process.stdin.on('data', d => input += d);
process.stdin.on('end', () => {
    out({ event: 'init', conversation_id: id, init: { model: args[args.indexOf('--model') + 1], argsLast: args.at(-1),
        compact: process.env.AGY_CLI_AUTO_COMPACT_OVERRIDE } });
    let total = 0;
    let turn = 0;
    const fs = require('fs'), path = require('path');
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
    for (const line of input.trim().split('\\n')) {
        let prompt = JSON.parse(line).message.content;
        total += 100;
        turn++;
        if (/лежит в|is in \\d+ files/.test(prompt)) {
            const files = walk(process.cwd()).filter(f => path.basename(f).startsWith('turn' + turn + '_')).sort();
            const read = process.env.FAKE_SKIP_LAST ? files.slice(0, -1) : files;
            for (const f of read) out({ event: 'step_update', step_update: { conversation_id: id, step_type: 'tool', tool_name: 'read_file', state: 'DONE',
                tool_info: { name: 'read_file', parameters: { Path: f } } } });
            prompt = 'files ' + files.length + ', ' + read.map(f => fs.readFileSync(f, 'utf8')).join('').length + ' chars';
        }
        out({ event: 'step_update', step_update: { conversation_id: id, step_type: 'agent_response', text_delta: 'x' } });
        if (prompt.includes('FAIL')) { out({ event: 'result', result: { conversation_id: id, status: 'ERROR', error: 'refused' } }); continue; }
        // Each model call reports its own usage; the result, the whole
        // conversation's running total (here: plus a past of 5000).
        out({ event: 'step_update', step_update: { conversation_id: id, step_type: 'agent_response', state: 'DONE',
            usage: { input_tokens: 100, output_tokens: 10, thinking_tokens: 4, cache_read_tokens: total - 100 } } });
        out({ event: 'result', result: { conversation_id: id, status: 'SUCCESS',
            response: 'answer to ' + prompt + ' (' + process.cwd() + ')',
            usage: { input_tokens: 5000 + total, output_tokens: 10, thinking_tokens: 4, cache_read_tokens: total - 100 } } });
    }
});
`);
    fs.chmodSync(bin, 0o755);
    return bin;
}

test('a chat through agy: one turn per prompt, each answer handed over as it ends', async () => {
    const bin = fakeAgy();
    const seen = [];
    const logs = [];
    const { conversation, turns } = await agyChat(['one', 'two'], { bin, model: 'm1', onTurn: t => seen.push(t.index), log: l => logs.push(l) });
    assert.match(conversation, /^conv-/);
    assert.deepEqual(seen, [0, 1]);
    assert.match(turns[1].response, /^answer to two/);
    // Not in the project: an empty folder of its own.
    assert.ok(!turns[0].response.includes(process.cwd() + ')'));
    // Usage per turn, from its own model calls, not the conversation's running total.
    assert.equal(turns[1].usage.input_tokens, 100);
    assert.equal(turns[1].usage.cache_read_tokens, 100);
    assert.equal(turns[1].context, 210);
    assert.match(logs[0], /model m1/);
});

test('a failed turn stops the chat and keeps what came before it', async () => {
    const bin = fakeAgy();
    const kept = [];
    await assert.rejects(agyChat(['one', 'FAIL', 'three'], { bin, conversation: 'conv-9', onTurn: t => kept.push(t.response) }), (e) => {
        assert.match(e.message, /turn 2 ended with ERROR: refused/);
        assert.equal(e.turns.length, 1);
        assert.equal(e.conversation, 'conv-9');
        return true;
    });
    assert.equal(kept.length, 1);
});

test('agy that cannot be started is reported by name', async () => {
    await assert.rejects(agyChat(['x'], { bin: '/nonexistent/agy' }), /not installed or not on the PATH/);
});

test('the stdin line and usage helpers', () => {
    assert.equal(inputLine('a\nb'), '{"event":"user","message":{"content":"a\\nb"}}');
    assert.deepEqual(addUsage({ input_tokens: 30, output_tokens: 5 }, { input_tokens: 10 }),
        { input_tokens: 40, output_tokens: 5, thinking_tokens: 0, cache_read_tokens: 0, total_tokens: 0 });
    assert.equal(contextAfter({ input_tokens: 2787, cache_read_tokens: 21542, output_tokens: 14 }), 24343);
    assert.equal(describeUsage({ input_tokens: 2000, cache_read_tokens: 10300, thinking_tokens: 4500, output_tokens: 5700 }),
        '12.3k in (10.3k cached), 4.5k reasoning, 1.2k answer');
});

test('prompt files through agy: answers saved beside them, a run resumes the same conversation', async () => {
    const bin = fakeAgy();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'send-'));
    const items = [1, 2, 3].map(k => ({ prompt: path.join(dir, `prompt_${k}.txt`), answer: path.join(dir, `answer_${k}.txt`) }));
    items.forEach((it, k) => fs.writeFileSync(it.prompt, k === 1 ? 'FAIL' : `p${k + 1}`));
    const chatFile = path.join(dir, 'chat.json');
    const builtAt = new Date(Date.now() - 1000).toISOString();

    await assert.rejects(sendPromptFiles(items, { bin, chatFile, builtAt }), /turn 2 ended with ERROR: refused/);
    assert.ok(fs.existsSync(items[0].answer));
    assert.ok(!fs.existsSync(items[1].answer));
    const first = JSON.parse(fs.readFileSync(chatFile, 'utf-8')).conversations[1];

    fs.writeFileSync(items[1].prompt, 'p2');
    await sendPromptFiles(items, { bin, chatFile, builtAt });
    const chat = JSON.parse(fs.readFileSync(chatFile, 'utf-8'));
    assert.equal(chat.conversations[2], first, 'continued, not started anew');
    assert.equal(chat.conversations[3], first);
    assert.match(fs.readFileSync(items[2].answer, 'utf-8'), /^answer to p3/);
    await assert.rejects(sendPromptFiles(items, { bin, chatFile, builtAt }), /already/);
});

test('separate prompts get a conversation each; an answer older than the build is refused', async () => {
    const bin = fakeAgy();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'send-'));
    const items = [1, 2].map(k => ({ prompt: path.join(dir, `prompt_${k}.txt`), answer: path.join(dir, `answer_${k}.txt`) }));
    items.forEach((it, k) => fs.writeFileSync(it.prompt, `p${k + 1}`));
    const chatFile = path.join(dir, 'chat.json');

    await sendPromptFiles(items, { bin, chatFile, separate: true, builtAt: new Date(Date.now() - 1000).toISOString() });
    const chat = JSON.parse(fs.readFileSync(chatFile, 'utf-8'));
    assert.notEqual(chat.conversations[1], chat.conversations[2]);

    await assert.rejects(sendPromptFiles(items, { bin, chatFile, builtAt: new Date(Date.now() + 60000).toISOString() }),
        /answer_1\.txt is older than the request/);
});

test('a long message is cut at line ends into parts that give it back', () => {
    const text = Array.from({ length: 3000 }, (_, i) => `строка ${i} ` + 'ж'.repeat(i % 50)).join('\n') + '\n';
    const parts = splitMessage(text, { maxBytes: 4000, maxLines: 70 });
    assert.equal(parts.join(''), text);
    for (const p of parts) {
        assert.ok(Buffer.byteLength(p) <= 4000);
        assert.ok(p.split('\n').length - 1 <= 70);
    }
    // A line longer than a part is cut where it has to be, still whole when joined.
    const long = 'щ'.repeat(5000) + '\nend';
    const cut = splitMessage(long, { maxBytes: 4000, maxLines: 70 });
    assert.equal(cut.join(''), long);
    assert.ok(cut.every(p => Buffer.byteLength(p) <= 4000));
});

test('a message over the inline limit goes as files, and a turn that leaves one unread is failed', async (t) => {
    const bin = fakeAgy();
    const big = 'x'.repeat(100) + '\n';
    const message = big.repeat(2000); // ~200 KB
    const logs = [];
    const { turns } = await agyChat(['short', message], { bin, log: l => logs.push(l) });
    assert.match(turns[0].response, /^answer to short/);
    assert.match(turns[1].response, new RegExp(`^answer to files \\d+, ${message.length} chars`));
    assert.ok(logs.some(l => /sent as \d+ file\(s\)/.test(l)));
    assert.ok(logs.some(l => /all \d+ file\(s\) of message 2 read/.test(l)));

    process.env.FAKE_SKIP_LAST = '1';
    t.after(() => { delete process.env.FAKE_SKIP_LAST; });
    await assert.rejects(agyChat([message], { bin }), /1 were not read whole/);
});

test('agy as the large model: the same invoke as an API client, the messages sent as one', async (t) => {
    const config = (await import('../src_v4/config.js')).default;
    const { createRawClient, extractUsage } = await import('../src_v4/core/llm_client.js');
    const saved = config.agy.bin;
    config.agy.bin = fakeAgy();
    t.after(() => { config.agy.bin = saved; });
    const client = createRawClient('agy', { modelName: 'gemini-4-neon-low' });
    const response = await client.invoke([{ content: 'system part' }, { content: 'user part' }]);
    assert.match(response.content, /^answer to system part\n\nuser part/);
    assert.deepEqual(extractUsage(response), { inputTokens: 100, outputTokens: 10, totalTokens: 110 });
});

test('a whole-book call through agy may be larger for Gemini than for a model that counts more tokens', async (t) => {
    const config = (await import('../src_v4/config.js')).default;
    const { bookCallBudget } = await import('../src_v4/core/llm_client.js');
    const saved = { provider: config.book_model.provider, model: config.agy.model };
    t.after(() => { config.book_model.provider = saved.provider; config.agy.model = saved.model; });
    config.book_model.provider = 'agy';
    config.agy.model = 'gemini-4-neon-high';
    assert.equal(bookCallBudget(), config.agy.bookTokenBudget);
    config.agy.model = 'claude-sonnet-5-5-low';
    assert.equal(bookCallBudget(), config.agy.bookTokenBudgetClaude);
    config.book_model.provider = 'google';
    assert.equal(bookCallBudget(), config.pipeline.bookCallTokenBudget);
});
