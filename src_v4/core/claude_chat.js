/**
 * A chat through the claude CLI (Claude Code) on its subscription: prompts in,
 * one answer per prompt out, all in one conversation. The same interface as
 * core/agy_chat.js, a different agent.
 *
 * Print mode with `--input-format stream-json` reads a message per stdin line
 * and ends each turn with a `result` event. Measured (2026-12-24, 2.1.357):
 * with no tools and a system prompt of our own the agent adds a few hundred
 * tokens to a chat, a message of 300 KB arrives whole, so nothing goes as
 * files, and a conversation is resumed by its id with its past in the cache.
 *
 * It is run bare of the person's own setup — settings, hooks, plugins, MCP
 * servers, CLAUDE.md — so a translation does not depend on whose machine it is
 * made on, and in an empty folder. The folder is always the same one: claude
 * keeps conversations by folder and resumes only those of the current one.
 *
 * The next prompt is written only after the answer to the one before: messages
 * waiting together may be taken as one turn.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import config from '../config.js';
import { addUsage, contextAfter } from './agy_chat.js';

const SYSTEM_PROMPT = 'You answer the user directly.';

/** The stdin line claude takes as one turn. */
export function claudeInputLine(prompt) {
    return JSON.stringify({ type: 'user', message: { role: 'user', content: String(prompt) } });
}

/** One model call's usage under the names agy's turns use; what is written to the cache was sent, and is input. */
export function claudeUsage(u = {}) {
    const input = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0);
    const output = u.output_tokens || 0;
    const cached = u.cache_read_input_tokens || 0;
    return {
        input_tokens: input, output_tokens: output, cache_read_tokens: cached,
        thinking_tokens: u.output_tokens_details?.thinking_tokens || 0,
        total_tokens: input + output + cached,
    };
}

/**
 * The environment claude is started with. An API key would be charged instead
 * of the subscription, and what a surrounding Claude Code session sets for its
 * children is not ours; where the sign-in is kept stays.
 */
export function claudeEnv(env = process.env, conf = config.claude || {}) {
    const keep = ['CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_OAUTH_TOKEN'];
    const out = Object.fromEntries(Object.entries(env).filter(([k]) =>
        keep.includes(k) || (!k.startsWith('CLAUDE') && !['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN'].includes(k))));
    if (conf.maxOutputTokens) out.CLAUDE_CODE_MAX_OUTPUT_TOKENS = String(conf.maxOutputTokens);
    return out;
}

/** "5h 12%, week 30%" — how much of the subscription is spent, from a rate_limit_event. */
export function describeQuota(info = {}) {
    const w = info.unifiedWindows || {};
    const part = (name, x) => (typeof x?.utilization === 'number' ? `${name} ${Math.round(x.utilization * 100)}%` : null);
    return [part('5h', w.five_hour), part('week', w.seven_day)].filter(Boolean).join(', ');
}

/**
 * Run the prompts as consecutive turns of one conversation. Options, result and
 * errors as agyChat's; a turn that stopped at the output limit has `cut`.
 */
export function claudeChat(prompts, opts = {}) {
    const conf = config.claude || {};
    const bin = opts.bin || conf.bin || 'claude';
    const log = opts.log || (() => {});
    const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
        '--model', opts.model || conf.model || 'claude-sonnet-5-6',
        '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--disable-slash-commands',
        '--system-prompt', SYSTEM_PROMPT];
    const effort = opts.effort || conf.effort;
    if (effort) args.push('--effort', effort);
    if (conf.compactAt) args.push('--autocompact', String(conf.compactAt));
    if (opts.conversation) args.push('--resume', opts.conversation);

    const cwd = path.join(os.tmpdir(), 'prozetta-claude');
    fs.mkdirSync(cwd, { recursive: true });

    return new Promise((resolve, reject) => {
        const child = spawn(bin, args, { cwd, env: claudeEnv(process.env, conf), stdio: ['pipe', 'pipe', 'pipe'] });

        const turns = [];
        let conversation = opts.conversation || null;
        let failure = null;
        let stderr = '';
        let buffer = '';
        let text = '';
        let started = false;
        let turnStart = Date.now();

        const send = () => {
            turnStart = Date.now();
            text = '';
            child.stdin.write(claudeInputLine(prompts[turns.length]) + '\n');
        };
        const fail = (message) => {
            if (failure) return;
            failure = new Error(message);
            child.kill();
        };
        // Nothing is streamed while the model reasons: time is the sign of life.
        const alive = setInterval(() => {
            log(`claude: turn ${turns.length + 1}/${prompts.length} — ${Math.round((Date.now() - turnStart) / 1000)}s`);
        }, 30000);

        const onEvent = (event) => {
            if (failure) return;
            if (event.session_id) conversation = event.session_id;
            if (event.type === 'system' && event.subtype === 'init' && !started) {
                started = true;
                log(`claude: conversation ${conversation}, model ${event.model}`);
            } else if (event.type === 'system' && event.subtype === 'compact_boundary') {
                // What follows is answered from a summary of the book.
                fail(`turn ${turns.length + 1}: claude compacted the conversation, which no longer holds the book; open a new chat`);
            } else if (event.type === 'assistant') {
                // An answer over the output limit is carried on in further
                // messages, and `result` holds only the last of them.
                for (const block of event.message?.content || []) if (block.type === 'text') text += block.text;
            } else if (event.type === 'rate_limit_event') {
                const quota = describeQuota(event.rate_limit_info);
                if (quota) log(`claude: subscription spent — ${quota}.`);
            } else if (event.type === 'result') {
                const n = turns.length + 1;
                if (event.subtype !== 'success' || event.is_error || event.stop_reason === 'refusal') {
                    const why = event.stop_reason === 'refusal' ? 'refusal' : event.subtype === 'success' ? 'an error' : event.subtype;
                    const said = event.result || (event.errors || []).join('; ');
                    fail(`turn ${n} ended with ${why}${said ? `: ${said}` : ''}`);
                    return;
                }
                const calls = event.usage?.iterations?.length ? event.usage.iterations : [event.usage];
                const turn = {
                    index: turns.length,
                    response: text || String(event.result || ''),
                    usage: addUsage({}, claudeUsage(event.usage)),
                    context: event.usage ? contextAfter(claudeUsage(calls.at(-1))) : null,
                    conversation,
                    ...(event.stop_reason === 'max_tokens' ? { cut: true } : {}),
                };
                turns.push(turn);
                try {
                    opts.onTurn?.(turn);
                } catch (e) {
                    fail(`could not keep the answer to turn ${n}: ${e.message}`);
                    return;
                }
                if (turns.length < prompts.length) send();
                else child.stdin.end();
            }
        };

        child.stdout.setEncoding('utf8');
        child.stdout.on('data', (data) => {
            buffer += data;
            let at;
            while ((at = buffer.indexOf('\n')) >= 0) {
                const line = buffer.slice(0, at).trim();
                buffer = buffer.slice(at + 1);
                if (!line) continue;
                let event;
                try { event = JSON.parse(line); } catch { continue; }
                onEvent(event);
            }
        });
        child.stderr.setEncoding('utf8');
        child.stderr.on('data', (data) => { stderr += data; });

        child.on('error', (e) => {
            clearInterval(alive);
            failure = failure || new Error(e.code === 'ENOENT' ? `"${bin}" is not installed or not on the PATH` : e.message);
            // One that never started has no `close` to wait for.
            if (child.pid === undefined) finish(null);
        });
        let finished = false;
        const finish = (code) => {
            if (finished) return;
            finished = true;
            clearInterval(alive);
            if (!failure && turns.length < prompts.length) {
                failure = new Error(`claude exited (code ${code}) after ${turns.length} of ${prompts.length} answer(s)` +
                    `${stderr.trim() ? `: ${stderr.trim().split('\n').slice(-3).join(' | ')}` : ''}`);
            }
            if (failure) {
                failure.turns = turns;
                failure.conversation = conversation;
                reject(failure);
            } else {
                resolve({ conversation, turns });
            }
        };
        child.on('close', finish);

        // A broken pipe here means claude died early; `close` says why.
        child.stdin.on('error', () => {});
        send();
    });
}
