import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { claudeChat, claudeEnv, claudeUsage, describeQuota } from '../src_v4/core/claude_chat.js';
import { sendPromptFiles, sendOptions, chatModel } from '../src_v4/core/chat_send.js';
import config from '../src_v4/config.js';

// A stand-in for claude: answers each stdin line as it comes with the events
// the real one sends. LONG is answered in two messages, of which `result` holds
// the last; FAIL ends its turn with an error, COMPACT compacts, CUT stops at the limit.
function fakeClaude() {
    const bin = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fake-claude-')), 'claude');
    fs.writeFileSync(bin, `#!/usr/bin/env node
const args = process.argv.slice(2);
const after = (name) => args.includes(name) ? args[args.indexOf(name) + 1] : null;
const id = after('--resume') || 'sess-' + process.hrtime.bigint();
const out = (e) => process.stdout.write(JSON.stringify({ session_id: id, ...e }) + '\\n');
const say = (text) => out({ type: 'assistant', message: { content: [{ type: 'thinking', thinking: 'hm' }, { type: 'text', text }] } });
let past = 0;
require('readline').createInterface({ input: process.stdin }).on('line', (line) => {
    const prompt = JSON.parse(line).message.content;
    out({ type: 'system', subtype: 'init', model: after('--model') });
    if (prompt === 'COMPACT') out({ type: 'system', subtype: 'compact_boundary' });
    if (prompt === 'FAIL') return out({ type: 'result', subtype: 'success', is_error: true, result: 'limit reached' });
    if (prompt === 'LONG') say('first half, ');
    const answer = prompt === 'LONG' ? 'second half' : 'answer to ' + prompt + ' by ' + after('--model') + ' in ' + process.cwd();
    say(answer);
    const usage = { input_tokens: 2, cache_creation_input_tokens: 98, cache_read_input_tokens: past, output_tokens: 10, output_tokens_details: { thinking_tokens: 4 } };
    past += 110;
    out({ type: 'result', subtype: 'success', is_error: false, result: answer, stop_reason: prompt === 'CUT' ? 'max_tokens' : 'end_turn', usage: { ...usage, iterations: [usage] } });
});
`);
    fs.chmodSync(bin, 0o755);
    return bin;
}

test('a chat through claude: one turn per prompt, usage and size counted per turn', async () => {
    const logs = [];
    const { conversation, turns } = await claudeChat(['one', 'two'], { bin: fakeClaude(), model: 'm1', log: l => logs.push(l) });
    assert.match(conversation, /^sess-/);
    assert.match(turns[1].response, /^answer to two by m1/);
    assert.ok(!turns[0].response.endsWith(process.cwd()));
    assert.deepEqual(turns[1].usage, { input_tokens: 100, output_tokens: 10, thinking_tokens: 4, cache_read_tokens: 110, total_tokens: 220 });
    assert.equal(turns[1].context, 220);
    assert.equal(logs.filter(l => /model m1/.test(l)).length, 1);
});

test('an answer carried on in a second message is taken whole; one stopped at the limit is marked', async () => {
    const { turns } = await claudeChat(['LONG', 'CUT'], { bin: fakeClaude() });
    assert.equal(turns[0].response, 'first half, second half');
    assert.equal(turns[0].cut, undefined);
    assert.equal(turns[1].cut, true);
});

test('a failed or compacted turn stops the chat and keeps what came before', async () => {
    const bin = fakeClaude();
    await assert.rejects(claudeChat(['one', 'FAIL', 'three'], { bin, conversation: 'sess-9' }), (e) => {
        assert.match(e.message, /turn 2 ended with an error: limit reached/);
        assert.equal(e.turns.length, 1);
        assert.equal(e.conversation, 'sess-9');
        return true;
    });
    await assert.rejects(claudeChat(['COMPACT'], { bin }), /compacted/);
    await assert.rejects(claudeChat(['x'], { bin: '/nonexistent/claude' }), /not installed or not on the PATH/);
});

test('claude is started on the subscription, without a surrounding session', () => {
    assert.deepEqual(claudeEnv({ PATH: '/bin', CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'cli', CLAUDE_CONFIG_DIR: '/c', ANTHROPIC_API_KEY: 'k' }, { maxOutputTokens: 5 }),
        { PATH: '/bin', CLAUDE_CONFIG_DIR: '/c', CLAUDE_CODE_MAX_OUTPUT_TOKENS: '5' });
    assert.equal(claudeUsage().total_tokens, 0);
    assert.equal(describeQuota({ unifiedWindows: { five_hour: { utilization: 0.12 }, seven_day: { utilization: 0.3 } } }), '5h 12%, week 30%');
});

test('--agent names a CLI agent, each with a model of its own', () => {
    const opts = (o) => (name) => o[name];
    assert.equal(sendOptions(opts({})).agent, undefined);
    assert.equal(sendOptions(opts({ agent: 'claude' })).agent, 'claude');
    assert.throws(() => sendOptions(opts({ agent: 'codex' })), /--agent takes agy or claude/);
    assert.throws(() => sendOptions(opts({ via: 'api', agent: 'claude' })), /--via cli/);
    assert.equal(chatModel({ via: 'cli' }), config.agy.model);
    assert.equal(chatModel({ via: 'cli', agent: 'claude' }), config.claude.model);
});

test('prompt files are resumed by the agent that holds them, and refused to another', async () => {
    const bin = fakeClaude();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'send-'));
    const items = [1, 2].map(k => ({ prompt: path.join(dir, `prompt_${k}.txt`), answer: path.join(dir, `answer_${k}.txt`) }));
    fs.writeFileSync(items[0].prompt, 'p1');
    fs.writeFileSync(items[1].prompt, 'FAIL');
    const chatFile = path.join(dir, 'chat.json');
    const builtAt = new Date(Date.now() - 1000).toISOString();
    await assert.rejects(sendPromptFiles(items, { bin, agent: 'claude', chatFile, builtAt }), /^Error: claude: turn 2/);
    fs.writeFileSync(items[1].prompt, 'p2');
    await assert.rejects(sendPromptFiles(items, { bin, agent: 'agy', chatFile, builtAt }), /not made through agy/);
    await sendPromptFiles(items, { bin, chatFile, builtAt });
    const chat = JSON.parse(fs.readFileSync(chatFile, 'utf-8'));
    assert.deepEqual(chat.agents, { 1: 'claude', 2: 'claude' });
    assert.equal(chat.conversations[1], chat.conversations[2]);
});
