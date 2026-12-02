/**
 * A chat through the agy CLI: prompts in, one answer per prompt out, all in one
 * conversation — what is otherwise pasted into a web console by hand.
 *
 * agy (Antigravity's command-line agent) in print mode with
 * `--input-format stream-json` reads one message per stdin line and runs a
 * turn for each in a single conversation; `--output-format stream-json` reports
 * every turn's end as a `result` event. Measured on a three-turn probe
 * (2026-12-02): one conversation, the earlier turns read from the cache, no
 * tool calls, about 10k tokens of the agent's own prompt per turn, and the
 * reasoning of each turn kept in the conversation.
 *
 * It is an agent, not a bare model: it is run in an empty folder of its own, so
 * there is nothing of the project's for it to read or change, and without
 * auto-approval of tools. Its auto-compaction would swap the book for a
 * summary of it, so the threshold is raised (config.agy.compactAt).
 *
 * Each answer is handed over as soon as its turn ends (`onTurn`), so a failure
 * on turn three leaves the first two saved. A turn that does not end in
 * success stops the run: the next prompt would build on a broken answer.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import config from '../config.js';

/** The stdin line agy takes as one turn. */
export function inputLine(prompt) {
    return JSON.stringify({ event: 'user', message: { content: String(prompt) } });
}

const USAGE_KEYS = ['input_tokens', 'output_tokens', 'thinking_tokens', 'cache_read_tokens', 'total_tokens'];

/** Two usages added up. */
export function addUsage(a = {}, b = {}) {
    return Object.fromEntries(USAGE_KEYS.map(k => [k, (a[k] || 0) + (b[k] || 0)]));
}

/**
 * The conversation's size after a model call: everything it was sent, cached or
 * not, plus what it wrote — reasoning included, which stays in the chat.
 */
export function contextAfter(step = {}) {
    return (step.input_tokens || 0) + (step.cache_read_tokens || 0) + (step.output_tokens || 0);
}

/**
 * Run the prompts as consecutive turns of one conversation.
 *
 * @param {string[]} prompts
 * @param {object} [opts]
 * @param {string} [opts.conversation]  continue this conversation instead of starting one
 * @param {string} [opts.model]         default config.agy.model
 * @param {string} [opts.effort]        low|medium|high|xhigh|max — agy's own default when absent
 * @param {string} [opts.bin]           default config.agy.bin
 * @param {(turn: {index: number, response: string, usage: object, context: number|null, conversation: string}) => void} [opts.onTurn]
 * @param {(text: string) => void} [opts.log]
 * @returns {Promise<{conversation: string|null, turns: Array<{index, response, usage, context}>}>}
 *   `usage` — this turn's model calls added up; `context` — the conversation's
 *   size after the turn (contextAfter of its last call), null if agy gave none.
 *   Not the result event's usage: that is the running total of the whole
 *   conversation, across runs, so a continued conversation reports its past too.
 * @throws {Error} when agy cannot be started, a turn fails, or it exits before answering every prompt;
 *   `error.turns` holds the turns that did succeed and `error.conversation` the conversation, for a retry
 */
export function agyChat(prompts, opts = {}) {
    const conf = config.agy || {};
    const bin = opts.bin || conf.bin || 'agy';
    const log = opts.log || (() => {});
    const args = ['--input-format', 'stream-json', '--output-format', 'stream-json',
        '--model', opts.model || conf.model || 'gemini-4-neon-high'];
    if (opts.effort) args.push('--effort', opts.effort);
    if (opts.conversation) args.push('--conversation', opts.conversation);
    // Last: -p takes the next argument as its prompt, and the prompts come on stdin.
    args.push('-p=');

    // Empty, and agy's alone: the agent sees no project files.
    const cwd = path.join(os.tmpdir(), 'prozetta-agy');
    fs.mkdirSync(cwd, { recursive: true });

    return new Promise((resolve, reject) => {
        const child = spawn(bin, args, {
            cwd,
            env: { ...process.env, AGY_CLI_AUTO_COMPACT_OVERRIDE: process.env.AGY_CLI_AUTO_COMPACT_OVERRIDE || conf.compactAt || '950K' },
            stdio: ['pipe', 'pipe', 'pipe'],
        });

        const turns = [];
        let conversation = opts.conversation || null;
        let usage = {};
        let lastCall = null;
        let failure = null;
        let stderr = '';
        let buffer = '';
        let received = 0;
        let lastReport = Date.now();
        let turnStart = Date.now();

        const fail = (message) => {
            if (failure) return;
            failure = new Error(message);
            child.kill();
        };

        const onEvent = (event) => {
            // Lines already read past a failed turn are answers built on it.
            if (failure) return;
            const body = event[event.event] || {};
            if (body.conversation_id || event.conversation_id) conversation = body.conversation_id || event.conversation_id;
            if (event.event === 'init') {
                log(`agy: conversation ${conversation}, model ${body.model}`);
            } else if (event.event === 'step_update') {
                received += (body.text_delta || '').length;
                // A model call's own usage comes with the step that ends it.
                if (body.state === 'DONE' && body.usage) {
                    usage = addUsage(usage, body.usage);
                    lastCall = body.usage;
                }
                if (Date.now() - lastReport > 30000) {
                    lastReport = Date.now();
                    // Reasoning streams nothing: time is the only sign of life then.
                    log(`agy: turn ${turns.length + 1}/${prompts.length} — ${Math.round((Date.now() - turnStart) / 1000)}s, ` +
                        `${received} characters of answer so far`);
                }
                // An agent that reaches for its tools is doing something else
                // than answering; there is nothing here it should touch.
                // A system message is agy's own, one per continued conversation.
                if (body.step_type && !['user_input', 'agent_response', 'system_message'].includes(body.step_type)) {
                    log(`agy: the agent took a step of its own (${body.step_type}).`);
                }
            } else if (event.event === 'result') {
                const turnUsage = usage;
                const context = lastCall ? contextAfter(lastCall) : null;
                usage = {};
                lastCall = null;
                received = 0;
                turnStart = Date.now();
                if (body.status !== 'SUCCESS' || body.finished_reason) {
                    fail(`turn ${turns.length + 1} ended with ${body.status}${body.finished_reason ? ` (${body.finished_reason})` : ''}` +
                        `${body.error ? `: ${body.error}` : ''}`);
                    return;
                }
                const turn = { index: turns.length, response: String(body.response || ''), usage: turnUsage, context, conversation };
                turns.push(turn);
                try {
                    opts.onTurn?.(turn);
                } catch (e) {
                    fail(`could not keep the answer to turn ${turn.index + 1}: ${e.message}`);
                }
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
            failure = failure || new Error(e.code === 'ENOENT' ? `"${bin}" is not installed or not on the PATH` : e.message);
        });
        child.on('close', (code) => {
            if (!failure && turns.length < prompts.length) {
                failure = new Error(`agy exited (code ${code}) after ${turns.length} of ${prompts.length} answer(s)` +
                    `${stderr.trim() ? `: ${stderr.trim().split('\n').slice(-3).join(' | ')}` : ''}`);
            }
            if (failure) {
                failure.turns = turns;
                failure.conversation = conversation;
                reject(failure);
            } else {
                resolve({ conversation, turns });
            }
        });

        // A broken pipe here means agy died early; `close` says why.
        child.stdin.on('error', () => {});
        child.stdin.end(prompts.map(inputLine).join('\n') + '\n');
    });
}

/** "12.3k in (10.1k cached), 4.5k reasoning, 1.2k answer" for a turn's usage. */
export function describeUsage(u) {
    const k = (n) => `${Math.round((n || 0) / 100) / 10}k`;
    const answer = Math.max(0, (u.output_tokens || 0) - (u.thinking_tokens || 0));
    return `${k((u.input_tokens || 0) + (u.cache_read_tokens || 0))} in (${k(u.cache_read_tokens)} cached), ` +
        `${k(u.thinking_tokens)} reasoning, ${k(answer)} answer`;
}

/**
 * Send prompt files through agy and save each answer beside it — the `run`
 * command of the tools that otherwise hand their prompts to a person
 * (prep.js, reference.js, glossary_prune.js).
 *
 * In one conversation, answers are a prefix of the prompts: the first prompt
 * without an answer is where a run resumes, continuing the conversation kept in
 * `chatFile`. With `separate`, every prompt is whole and goes to a conversation
 * of its own. An answer older than the build is from an earlier request, and
 * would be taken for an answer to this one: the run refuses rather than skip
 * past it.
 *
 * @param {Array<{prompt: string, answer: string}>} items  file paths, in order
 * @param {object} opts
 * @param {string} opts.chatFile      where the conversation and the usage are kept
 * @param {string} [opts.builtAt]     ISO time of the build the prompts come from
 * @param {boolean} [opts.separate]
 * @param {string} [opts.model]
 * @param {string} [opts.effort]
 * @param {string} [opts.bin]
 * @param {(text: string) => void} [opts.log]
 * @throws {Error} with a message for a person
 */
export async function sendPromptFiles(items, opts) {
    const log = opts.log || (() => {});
    const built = opts.builtAt ? Date.parse(opts.builtAt) : 0;
    const name = (f) => path.basename(f);
    for (const it of items) {
        if (fs.existsSync(it.answer) && fs.statSync(it.answer).mtimeMs < built) {
            throw new Error(`${name(it.answer)} is older than the request it would answer: move it aside, or remove it.`);
        }
    }
    const answered = items.map(it => fs.existsSync(it.answer));
    if (answered.every(Boolean)) throw new Error('Every prompt has its answer already.');

    let chat = fs.existsSync(opts.chatFile) ? JSON.parse(fs.readFileSync(opts.chatFile, 'utf-8')) : null;
    if (!chat || Date.parse(chat.builtAt || 0) !== built) chat = { builtAt: opts.builtAt || null, conversations: {}, turns: [] };
    const save = () => fs.writeFileSync(opts.chatFile, JSON.stringify(chat, null, 2));
    const keep = (k) => (turn) => {
        fs.writeFileSync(items[k].answer, turn.response);
        chat.conversations[k + 1] = turn.conversation;
        chat.model = opts.model || config.agy?.model;
        chat.turns.push({ prompt: k + 1, usage: turn.usage, context: turn.context, at: new Date().toISOString() });
        save();
        log(`${name(items[k].answer)} saved — ${describeUsage(turn.usage)}.`);
    };
    const run = async (texts, conversation, onTurn) => {
        try {
            await agyChat(texts, { conversation, model: opts.model, effort: opts.effort, bin: opts.bin, log, onTurn });
        } catch (e) {
            throw new Error(`agy: ${e.message}. The answers saved so far are kept; run again to ask for the rest.`);
        }
    };

    if (opts.separate) {
        for (let k = 0; k < items.length; k++) {
            if (answered[k]) continue;
            log(`Sending ${name(items[k].prompt)} through agy, in a conversation of its own.`);
            await run([fs.readFileSync(items[k].prompt, 'utf-8')], undefined, keep(k));
        }
        return;
    }

    const first = answered.indexOf(false);
    if (answered.slice(first).some(Boolean)) {
        throw new Error(`${name(items[first].answer)} is missing while later answers are there: answers come in order. ` +
            'Remove the later ones or add the missing one.');
    }
    const conversation = first > 0 ? chat.conversations[first] : undefined;
    if (first > 0 && !conversation) {
        throw new Error(`The answers before ${name(items[first].prompt)} were not made through agy, so there is no conversation ` +
            `to continue: send it by hand in the chat they came from.`);
    }
    log(`Sending ${items.slice(first).map(it => name(it.prompt)).join(', ')} through agy` +
        `${conversation ? `, continuing conversation ${conversation}` : ''}. A whole book takes a while.`);
    let index = first;
    await run(items.slice(first).map(it => fs.readFileSync(it.prompt, 'utf-8')), conversation, (turn) => keep(index++)(turn));
}
