/**
 * Who carries a chat's requests to the model and brings the answers back.
 *
 *   cli   a command-line agent on its subscription — agy (core/agy_chat.js) or
 *         claude (core/claude_chat.js); it holds the conversation, so it
 *         continues only chats it opened itself
 *   api   the large model's provider, with a key (core/api_chat.js); the chat is
 *         sent whole every turn, so it continues any
 *
 * By hand is the third way, and needs no code here: the requests and answers
 * are files, and a person moves them. The tools build requests and check answers
 * without knowing which of the three it was.
 */
import fs from 'fs';
import path from 'path';
import { agyChat, describeUsage } from './agy_chat.js';
import { claudeChat } from './claude_chat.js';
import { apiChat, apiTokenLimit, ownTokenLimit } from './api_chat.js';
import { llmManager } from './llm_client.js';
import { usageTracker } from './usage_tracker.js';
import { ProjectState } from './state_manager.js';
import config from '../config.js';

export const VIAS = ['cli', 'api'];

/** The command-line agents, by the name that is also their block in the config. */
const AGENT_CHATS = { agy: agyChat, claude: claudeChat };
export const AGENTS = Object.keys(AGENT_CHATS);
export const DEFAULT_AGENT = 'agy';

/** The agent holding a chat, from a record of them: one kept before there was a choice is agy's. */
export const agentOf = (agents, chat) => agents?.[chat] || DEFAULT_AGENT;

/** How a carrier is called in a message. */
export const viaName = (via, agent = DEFAULT_AGENT) => (via === 'api' ? 'the API' : agent);

/**
 * `--via`, `--agent`, `--provider`, `--model` and `--effort` off a command line.
 * `agent` is left undefined when none is named: a chat under way settles it.
 * @param {(name: string) => string|undefined} option
 * @throws {Error} with a message for a person
 */
export function sendOptions(option) {
    const via = option('via') || 'cli';
    const agent = option('agent');
    const provider = option('provider');
    if (!VIAS.includes(via)) throw new Error(`--via takes ${VIAS.join(' or ')}.`);
    if (provider && via !== 'api') throw new Error('--provider goes with --via api.');
    if (agent && via !== 'cli') throw new Error('--agent goes with --via cli.');
    if (agent && !AGENTS.includes(agent)) throw new Error(`--agent takes ${AGENTS.join(' or ')}.`);
    const opts = { via, agent, provider, model: option('model'), effort: option('effort') };
    // A wrong provider is said before anything is built or sent.
    if (via === 'api') llmManager.getChatSettings(opts);
    return opts;
}

/** The model a chat sent with these options goes to. */
export function chatModel({ via, agent = DEFAULT_AGENT, provider, model }) {
    return via === 'api' ? llmManager.getChatSettings({ provider, model }).conf.modelName : model || config[agent]?.model;
}

/** The turns of one chat, by whichever carrier; see agyChat, claudeChat and apiChat. */
export function sendChat(prompts, { via, agent = DEFAULT_AGENT, ...opts }) {
    return via === 'api' ? apiChat(prompts, opts) : AGENT_CHATS[agent](prompts, opts);
}

/** Share of the output limit left to the answer; the rest is for reasoning, which spends the same allowance. */
const ANSWER_SHARE = 0.6;
/** Output tokens a token of source comes to: a longer text, counted larger than our tokenizer counts it. */
const OUTPUT_PER_SOURCE_TOKEN = 1.5;
/**
 * Share of a chat one turn's source may take. Half the chat may be its seed, and
 * the other half has to hold the turn, its glossary and its answer: of no
 * consequence at 200k, and what keeps a turn inside a small window.
 */
const SOURCE_SHARE = 0.15;

/**
 * config.batch as a carrier needs it. By API a chat may be no larger than one
 * request to that provider (its own limit stands even above epochTokens), its seed no more than half of that, no reasoning stays in it, and a
 * turn may ask for no more than one answer can hold.
 */
export function batchSettings(via, sendOpts = {}) {
    const s = {
        size: Number(config.batch.size),
        epochTokens: Number(config.batch.epochTokens),
        seedTokens: Number(config.batch.seedTokens),
        thinkingPerTurn: Number(config.batch.thinkingPerTurn),
    };
    if (via !== 'api') return s;
    const epochTokens = ownTokenLimit(sendOpts) || Math.min(s.epochTokens, apiTokenLimit(sendOpts));
    const output = Number(llmManager.getChatSettings(sendOpts).conf.maxOutputTokens) || 65536;
    return {
        ...s, epochTokens,
        seedTokens: Math.min(s.seedTokens, Math.floor(epochTokens / 2)),
        noReasoning: true,
        maxSourceTokens: Math.floor(Math.min(output * ANSWER_SHARE / OUTPUT_PER_SOURCE_TOKEN, epochTokens * SOURCE_SHARE)),
    };
}

/**
 * Put what an API charged for into the project's token count, a run that failed
 * halfway included. An agent's subscription is not counted there.
 */
export function saveChatUsage(root, prefix) {
    if (!usageTracker.hasData) return;
    const state = new ProjectState(root, prefix);
    state.load();
    state.save();
}

/**
 * Send prompt files to the model and save each answer beside it — the `run`
 * command of the tools that otherwise hand their prompts to a person
 * (prep.js, reference.js, glossary_prune.js).
 *
 * In one conversation, answers are a prefix of the prompts, and the first prompt
 * without an answer is where a run resumes: through a CLI agent by continuing
 * the conversation kept in `chatFile`, by API by sending the answered ones
 * again. With `separate`, every prompt is whole and goes to a conversation of
 * its own. An answer older than the build is from an earlier request, and
 * would be taken for an answer to this one: the run refuses rather than skip
 * past it.
 *
 * @param {Array<{prompt: string, answer: string}>} items  file paths, in order
 * @param {object} opts
 * @param {string} opts.chatFile      where the conversation and the usage are kept
 * @param {string} [opts.builtAt]     ISO time of the build the prompts come from
 * @param {boolean} [opts.separate]
 * @param {'cli'|'api'} [opts.via]    default cli
 * @param {'agy'|'claude'} [opts.agent]  by cli; default the one the answers so far came from
 * @param {string} [opts.provider]    by API
 * @param {string} [opts.stage]       what an API's spend is recorded as
 * @param {string} [opts.model]
 * @param {string} [opts.effort]
 * @param {string} [opts.bin]
 * @param {(text: string) => void} [opts.log]
 * @throws {Error} with a message for a person
 */
export async function sendPromptFiles(items, opts) {
    const log = opts.log || (() => {});
    const via = opts.via || 'cli';
    const byApi = via === 'api';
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
    // An unnamed agent is the one that gave the answers there are.
    const lastAnswered = answered.lastIndexOf(true) + 1;
    const agent = byApi ? undefined : opts.agent || agentOf(chat.agents, lastAnswered);
    const how = byApi ? 'by API' : `through ${agent}`;
    const save = () => fs.writeFileSync(opts.chatFile, JSON.stringify(chat, null, 2));
    const read = (f) => fs.readFileSync(f, 'utf-8');
    const keep = (k) => (turn) => {
        // Half an answer is not one: its JSON would fail to read, and as an
        // answer in place it would be skipped by the next run. Kept aside, as
        // it was paid for.
        if (turn.cut) {
            const aside = path.join(path.dirname(items[k].answer), `cut_${name(items[k].answer)}`);
            fs.writeFileSync(aside, turn.response);
            throw new Error(`the answer to ${name(items[k].prompt)} stopped at the output limit (kept as ${name(aside)}). ` +
                'Raise maxOutputTokens or lower the thinking level of the large model in the settings');
        }
        fs.writeFileSync(items[k].answer, turn.response);
        if (turn.conversation) {
            chat.conversations[k + 1] = turn.conversation;
            chat.agents = { ...chat.agents, [k + 1]: agent };
        }
        // Not left over from an earlier build's agent: this answer is not in it.
        else delete chat.conversations[k + 1];
        chat.via = via;
        chat.model = chatModel({ ...opts, via, agent });
        chat.turns.push({ prompt: k + 1, via, ...(agent ? { agent } : {}), usage: turn.usage, context: turn.context, at: new Date().toISOString() });
        save();
        log(`${name(items[k].answer)} saved — ${describeUsage(turn.usage)}.`);
    };
    const run = async (texts, chatSoFar, onTurn) => {
        try {
            await sendChat(texts, {
                ...chatSoFar, via, agent, provider: opts.provider, model: opts.model, effort: opts.effort,
                stage: opts.stage, bin: opts.bin, log, onTurn,
            });
        } catch (e) {
            throw new Error(`${byApi ? 'API' : agent}: ${e.message}. The answers saved so far are kept; run again to ask for the rest.`);
        }
    };

    if (opts.separate) {
        for (let k = 0; k < items.length; k++) {
            if (answered[k]) continue;
            log(`Sending ${name(items[k].prompt)} ${how}, in a chat of its own.`);
            await run([read(items[k].prompt)], {}, keep(k));
        }
        return;
    }

    const first = answered.indexOf(false);
    if (answered.slice(first).some(Boolean)) {
        throw new Error(`${name(items[first].answer)} is missing while later answers are there: answers come in order. ` +
            'Remove the later ones or add the missing one.');
    }
    const conversation = !byApi && first > 0 && agentOf(chat.agents, first) === agent ? chat.conversations[first] : undefined;
    if (!byApi && first > 0 && !conversation) {
        throw new Error(`The answers before ${name(items[first].prompt)} were not made through ${agent}, so there is no conversation ` +
            `to continue: send it by API, or by hand in the chat they came from.`);
    }
    const history = byApi ? items.slice(0, first).map(it => ({ prompt: read(it.prompt), answer: read(it.answer) })) : undefined;
    log(`Sending ${items.slice(first).map(it => name(it.prompt)).join(', ')} ${how}` +
        `${conversation ? `, continuing conversation ${conversation}` : history?.length ? `, after the ${history.length} answered` : ''}. A whole book takes a while.`);
    let index = first;
    await run(items.slice(first).map(it => read(it.prompt)), { conversation, history }, (turn) => keep(index++)(turn));
}
