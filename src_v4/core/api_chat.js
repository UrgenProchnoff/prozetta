/**
 * A chat over an API: the same turns agy carries (core/agy_chat.js), sent to the
 * large model's provider with a key.
 *
 * An API keeps no conversation, so every turn sends the chat again: the turns
 * before it and their answers, read back from the files they were saved in.
 * That is also why any chat can be continued here, one begun by hand or through
 * agy included — the files are the chat. What came before is the same bytes
 * every time, which is what a provider's prefix cache needs; how much was read
 * from it is in each turn's usage.
 *
 * The model's reasoning is not part of what is sent back, so a chat grows only
 * by its turns and answers.
 */
import { HumanMessage, AIMessage } from '@langchain/core/messages';
import { llmManager, explainCallFailure, extractUsage } from './llm_client.js';
import { usageTracker } from './usage_tracker.js';
import { countTokens } from './tokenizer.js';
import config from '../config.js';

/**
 * The largest request sent to a provider, as counted here: its own chatTokens,
 * or the limit common to all.
 * @param {{provider?: string}} [opts]  as for llmManager.getChatSettings
 */
export function apiTokenLimit(opts = {}) {
    return ownTokenLimit(opts) || Number(config.pipeline?.bookCallTokenBudget) || 200000;
}

/** The limit set for the provider itself, or 0. */
export function ownTokenLimit({ provider } = {}) {
    return Math.max(0, Number(llmManager.getChatSettings({ provider }).conf.chatTokens) || 0);
}

/**
 * A response's usage under the names agy's turns use: what was sent and not
 * cached, what came from the cache, and the output with its reasoning.
 */
export function usageOf(response) {
    const total = extractUsage(response);
    if (!total) return {};
    const um = response.usage_metadata || {};
    const cached = um.input_token_details?.cache_read || 0;
    // Google counts reasoning only in the total, OpenAI names it among the output.
    const thinking = um.output_token_details?.reasoning
        ?? Math.max(0, (um.total_tokens || 0) - (um.input_tokens || 0) - (um.output_tokens || 0));
    return {
        input_tokens: Math.max(0, total.inputTokens - cached),
        cache_read_tokens: cached,
        output_tokens: total.outputTokens,
        thinking_tokens: thinking,
        total_tokens: total.totalTokens,
    };
}

/** Did the answer stop at the output limit rather than at its end? */
export function wasCut(response) {
    const meta = response?.response_metadata || {};
    return /^(max[_ ]?tokens|length)$/i.test(String(meta.finishReason || meta.finish_reason || ''));
}

/**
 * Run the prompts as consecutive turns of one chat.
 *
 * @param {string[]} prompts
 * @param {object} [opts]
 * @param {Array<{prompt: string, answer: string}>} [opts.history]  the chat so far
 * @param {string} [opts.provider]  default: the large model's (llmManager.getChatSettings)
 * @param {string} [opts.model]
 * @param {string} [opts.effort]    low|medium|high, for Google's thinking level
 * @param {string} [opts.stage]     what the spend is recorded as
 * @param {number} [opts.limit]     largest request to send, in tokens as counted here
 * @param {(turn: {index, response, usage, context, cut: boolean}) => void} [opts.onTurn]
 * @param {(text: string) => void} [opts.log]
 * @returns {Promise<{conversation: null, turns: Array}>}  as agyChat; `cut` marks
 *   an answer that stopped at the output limit
 * @throws {Error} with `turns`, the turns that did succeed
 */
export async function apiChat(prompts, opts = {}) {
    const log = opts.log || (() => {});
    const turns = [];
    const limit = opts.limit ?? apiTokenLimit(opts);
    const messages = (opts.history || []).flatMap(h => [new HumanMessage(h.prompt), new AIMessage(h.answer)]);
    let tokens = messages.reduce((n, m) => n + countTokens(m.content), 0);
    const { provider, conf } = llmManager.getChatSettings(opts);
    const fail = (message) => Object.assign(new Error(message), { turns, conversation: null });

    for (const prompt of prompts) {
        messages.push(new HumanMessage(String(prompt)));
        tokens += countTokens(String(prompt));
        // Refused here rather than by the service: the answer is the same and
        // a refused call still counts against a day's allowance.
        if (tokens > limit) {
            throw fail(`the request is ~${Math.round(tokens / 1000)}k tokens, over the limit of ${Math.round(limit / 1000)}k for one large request. ` +
                `If ${provider} takes more, raise its chat limit (chatTokens in its settings); otherwise send it through a CLI agent or by hand`);
        }
        log(`API: ${provider} / ${conf.modelName}, ~${Math.round(tokens / 1000)}k tokens${messages.length > 1 ? ', the chat so far included' : ''}.`);
        const started = Date.now();
        // Nothing comes back until the whole answer does: time is the sign of life.
        const beat = setInterval(() => log(`API: waiting for the answer — ${Math.round((Date.now() - started) / 1000)}s`), 30000);
        let response;
        try {
            usageTracker.setStage(opts.stage || 'chat');
            response = await llmManager.getChatClient(opts).invoke(messages);
        } catch (e) {
            throw fail(explainCallFailure(e, provider, conf));
        } finally {
            clearInterval(beat);
        }
        const text = String(response.content || '');
        if (!text.trim()) throw fail(`${provider}/${conf.modelName} gave an empty answer`);
        const usage = usageOf(response);
        const turn = {
            index: turns.length, response: text, usage, conversation: null, cut: wasCut(response),
            context: usage.total_tokens ? usage.total_tokens - (usage.thinking_tokens || 0) : null,
        };
        turns.push(turn);
        messages.push(new AIMessage(text));
        tokens += countTokens(text);
        opts.onTurn?.(turn);
        // What follows would build on half an answer.
        if (turn.cut && turns.length < prompts.length) throw fail(`the answer to turn ${turns.length} stopped at the output limit`);
    }
    return { conversation: null, turns };
}
