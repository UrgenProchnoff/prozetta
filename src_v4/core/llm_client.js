import { ChatOpenAI } from "@langchain/openai";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { HarmCategory, HarmBlockThreshold } from "@google/generative-ai";
import config from '../config.js';

// Translating arbitrary book prose (violence, sex, profanity in fiction) trips
// Gemini's default safety filters, which then return zero candidates and make
// langchain crash reading `.message` of an empty generation. Disable blocking.
const GEMINI_SAFETY_SETTINGS = [
    HarmCategory.HARM_CATEGORY_HARASSMENT,
    HarmCategory.HARM_CATEGORY_HATE_SPEECH,
    HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
    HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
].map(category => ({ category, threshold: HarmBlockThreshold.BLOCK_NONE }));
import { RateLimiter } from '../utils/rate_limiter.js';
import { usageTracker } from './usage_tracker.js';
import { AGENTS, DEFAULT_AGENT, isAgent, agentChat } from './cli_agents.js';

/**
 * Pull token counts out of an LLM response across the shapes the different
 * clients return. LangChain standardizes on `usage_metadata`; OpenAI-compatible
 * and Google clients sometimes only fill `response_metadata`. Returns null when
 * the backend reported no usage (e.g. some local servers without include_usage).
 */
export function extractUsage(response) {
    const um = response?.usage_metadata;
    if (um && (um.input_tokens != null || um.output_tokens != null)) {
        const i = um.input_tokens || 0, t = um.total_tokens || 0;
        // Thinking is output: Google leaves it out of output_tokens and puts it
        // in the total only (see settle in usage_tracker).
        const o = Math.max(um.output_tokens || 0, t - i);
        return { inputTokens: i, outputTokens: o, totalTokens: t || i + o };
    }
    const rm = response?.response_metadata || {};
    const tu = rm.tokenUsage || rm.usage || rm.usageMetadata;
    if (tu) {
        const i = tu.promptTokens ?? tu.prompt_tokens ?? tu.input_tokens ?? tu.promptTokenCount ?? 0;
        const o = tu.completionTokens ?? tu.completion_tokens ?? tu.output_tokens ?? tu.candidatesTokenCount ?? 0;
        const t = tu.totalTokens ?? tu.total_tokens ?? tu.totalTokenCount ?? i + o;
        if (i || o || t) return { inputTokens: i, outputTokens: Math.max(o, t - i), totalTokens: t };
    }
    return null;
}

/**
 * ChatGoogleGenerativeAI that reports WHY a response is empty.
 *
 * When the API blocks a request, langchain maps it to zero generations and the
 * block reason (promptFeedback) survives only inside `_generate`'s ChatResult —
 * `generate()` drops it in `_combineLLMOutput` and `invoke()` crashes with a
 * bare TypeError. So this is the last spot where the reason can be attached to
 * the error. Same for present-but-empty candidates: surface finishReason
 * (SAFETY / RECITATION / MAX_TOKENS / ...) instead of a silent empty string.
 */
class ChatGoogleGenerativeAIWithDiagnostics extends ChatGoogleGenerativeAI {
    constructor(fields) {
        super(fields);
        // The constructor takes no timeout and passes none to the SDK, so the
        // setting in google_model did nothing. Nor does a per-call timeout help:
        // it becomes an abort signal, and _generate calls completionWithRetry
        // without passing the signal on. So the signal is made here, at the one
        // place every non-streaming request goes through.
        this.requestTimeout = fields.requestTimeout;
    }

    completionWithRetry(request, options) {
        const signal = options?.signal
            ?? (this.requestTimeout ? AbortSignal.timeout(this.requestTimeout) : undefined);
        return super.completionWithRetry(request, { ...options, signal });
    }

    async _generate(messages, options, runManager) {
        const result = await super._generate(messages, options, runManager);
        const gen = result.generations?.[0];
        if (!gen) {
            const feedback = result.llmOutput?.filters;
            const gemmaHint = /gemma/i.test(this.model)
                ? ' Gemma models have a built-in content filter that cannot be disabled via safety settings.'
                : '';
            const err = new Error(
                `[${this.model}] Google API returned an empty response (0 candidates)` +
                (feedback ? `; promptFeedback: ${JSON.stringify(feedback)}` : '') +
                `. Its content filter most likely blocked the text of this chunk.${gemmaHint}`
            );
            err.contentBlocked = true; // permanent for this text — retries won't help
            throw err;
        }
        const reason = gen.generationInfo?.finishReason;
        if (!gen.text && reason && reason !== 'STOP') {
            const ratings = gen.generationInfo?.safetyRatings;
            const err = new Error(
                `[${this.model}] Google API returned empty content; finishReason=${reason}` +
                (ratings?.length ? `, safetyRatings: ${JSON.stringify(ratings)}` : '') +
                (reason === 'MAX_TOKENS' ? '. Try raising maxOutputTokens in the settings.' : '')
            );
            // SAFETY / RECITATION / PROHIBITED_CONTENT / ... are permanent for
            // this text; MAX_TOKENS is a config problem, not a content block.
            err.contentBlocked = reason !== 'MAX_TOKENS';
            throw err;
        }
        return result;
    }
}

/**
 * ChatOpenAI that reports WHY a response is empty — the same service the class
 * above does for Google, for the other half of the providers.
 *
 * The OpenAI shape carries the reason in `finish_reason`, and langchain keeps it
 * in `generationInfo` inside `_generate`. What the caller gets back does not
 * have it: off the non-streaming path `response_metadata` is given `usage` and
 * `system_fingerprint` only when the provider sent a fingerprint, and
 * `finish_reason` never at all. So this is the only place the reason can be
 * attached to the error.
 *
 * It matters most behind a gateway in front of Google, which is how a person
 * without a Google key reaches Gemini. A refusal arrives there as HTTP 200 with
 * `finish_reason: "content_filter: PROHIBITED_CONTENT"`, no `message` in the
 * choice at all, and zero completion tokens. Without this, a stage sees an empty
 * string, calls it "Empty response", and spends its whole retry budget — and the
 * next run's budget, since nothing gets marked — on text that will never come
 * back.
 */
class ChatOpenAIWithDiagnostics extends ChatOpenAI {
    async _generate(messages, options, runManager) {
        const result = await super._generate(messages, options, runManager);
        const gen = result.generations?.[0];
        if (gen?.text) return result;

        // Two shapes to read: the non-streaming path puts finish_reason in
        // generationInfo, the streaming one folds it into response_metadata.
        const reason = String(gen?.generationInfo?.finish_reason
            || gen?.message?.response_metadata?.finish_reason || '');
        const tu = result.llmOutput?.tokenUsage || result.llmOutput?.estimatedTokenUsage || {};
        const usage = extractUsage(gen?.message)
            || { inputTokens: tu.promptTokens, outputTokens: tu.completionTokens };
        const what = `[${this.model}] The provider returned ${gen ? 'empty content' : 'no answer at all'}`
            + (reason ? `; finish_reason=${reason}` : '; with no finish_reason to say why')
            + ` (${usage.inputTokens ?? '?'} tokens in, ${usage.outputTokens ?? 0} out)`;

        // A filter's refusal is permanent for this text: the same words are
        // refused every time, so the stage is told to stop rather than to spend
        // its budget proving it. The reason is matched loosely on purpose —
        // "content_filter" is the documented value, but a gateway in front of
        // another provider appends that provider's own word for it
        // ("content_filter: PROHIBITED_CONTENT").
        if (/content[_ -]?filter|safety|prohibited|blocked|recitation/i.test(reason)) {
            const err = new Error(`${what}. Its content filter blocked the text of this chunk.`);
            err.contentBlocked = true;
            throw err;
        }
        if (/length|max[_ ]?tokens/i.test(reason)) {
            // Nothing but the limit came back: a model that reasons before it
            // answers can spend everything on the reasoning. Measured with
            // gemma-4 on a local server, a draft normally reasons for ~12,000
            // tokens, and 2 drafts in 13 went on until the server's context was
            // full (n_ctx 32000) without writing a word. That is a matter of
            // chance, not of the text — the stage retries it — and the ceiling
            // is not always a setting of ours: a local server stops at its own
            // context size.
            const err = new Error(`${what}. The model used its whole output allowance without an answer — ` +
                `usually reasoning that never finished. ${this.limitHint || 'The ceiling is maxOutputTokens in the settings.'}`);
            err.outputExhausted = true;
            throw err;
        }
        // Anything else: an ordinary empty answer, or a provider that says
        // nothing about why. Worth saying out loud, not worth calling final —
        // another attempt may well come back with text.
        console.warn(`${what}.`);
        return result;
    }
}

// Parse a Google "45s" / "1.5s" / "0.75s" protobuf duration into milliseconds.
function parseDurationMs(s) {
    const m = /^([\d.]+)s$/.exec(String(s || '').trim());
    return m ? Math.round(parseFloat(m[1]) * 1000) : null;
}

/**
 * Recognize a rate-limit / quota error (HTTP 429) across providers and pull out
 * the useful bits: which quota was hit and how long the API asks us to wait.
 *
 * Google (google.rpc) puts them in a structured `errorDetails` array
 * (QuotaFailure.violations[].quotaId + RetryInfo.retryDelay); OpenAI-compatible
 * providers (Groq, local) use a Retry-After header or an "try again in 1.5s"
 * phrase in the message. Returns null when the error isn't a 429.
 */
export function parseRateLimit(error) {
    const status = error?.status ?? error?.response?.status ?? error?.code;
    const msg = String(error?.message || '');
    const is429 = status === 429 || status === 'RESOURCE_EXHAUSTED'
        || /\b429\b|too many requests|resource[_ ]?exhausted|rate.?limit|quota/i.test(msg);
    if (!is429) return null;

    let retryDelayMs = null, quotaId = null;

    // Google: structured google.rpc details (array of typed objects).
    const details = Array.isArray(error?.errorDetails) ? error.errorDetails : [];
    for (const d of details) {
        const type = d?.['@type'] || '';
        if (type.includes('QuotaFailure') && Array.isArray(d.violations) && d.violations[0]) {
            quotaId = d.violations[0].quotaId || d.violations[0].quotaMetric || quotaId;
        }
        if (type.includes('RetryInfo') && d.retryDelay) {
            retryDelayMs = parseDurationMs(d.retryDelay) ?? retryDelayMs;
        }
    }

    // OpenAI/Groq: Retry-After[-ms] header (object or Headers instance).
    const headers = error?.headers || error?.response?.headers;
    if (retryDelayMs == null && headers) {
        const get = (k) => (typeof headers.get === 'function' ? headers.get(k) : headers[k]);
        const raMs = get('retry-after-ms');
        const ra = get('retry-after');
        if (raMs != null && raMs !== '') retryDelayMs = parseInt(raMs, 10);
        else if (ra != null && ra !== '') retryDelayMs = Math.round(parseFloat(ra) * 1000);
    }
    // Last resort: an "in 1.5s" / "in 200ms" phrase inside the message.
    if (retryDelayMs == null) {
        const m = /(?:try again|retry) in\s+([\d.]+)\s*(ms|s)/i.exec(msg);
        if (m) retryDelayMs = Math.round(parseFloat(m[1]) * (m[2].toLowerCase() === 'ms' ? 1 : 1000));
    }

    if (retryDelayMs != null && !Number.isFinite(retryDelayMs)) retryDelayMs = null;
    return { retryDelayMs, quotaId, oversized: isOversizedPrompt(quotaId) };
}

/**
 * Is this a 429 that waiting cannot cure — one prompt larger than a per-minute
 * allowance?
 *
 * A per-minute quota normally clears by waiting, which is why 429s are retried
 * at all. But when the quota counts input tokens and a single request exceeds
 * the window on its own, every retry sends the same oversized prompt into the
 * same wall. Measured on Morphotrophic: a 195,000-token review was refused four
 * times over eight minutes, each attempt waiting out the delay the API itself
 * asked for, and it could not have succeeded on the hundredth.
 */
function isOversizedPrompt(quotaId) {
    return /InputTokens/i.test(String(quotaId || '')) && /PerMinute/i.test(String(quotaId || ''));
}

/**
 * Recognize a transient server-side failure — the provider is overloaded or
 * briefly down, and the very same request will succeed shortly.
 *
 * Observed in practice: a whole-book call died on "503 Service Unavailable:
 * This model is currently experiencing high demand", taking the stage down with
 * a stack trace. Unlike a content block (permanent for this text) or a daily
 * quota (won't clear soon), this is exactly the case worth waiting out — and it
 * is worth it most on book-level calls, where an abort burns a slot from a
 * 20-per-day allowance.
 *
 * Deliberately excludes 4xx other than 408/429: a bad key, a bad model name or
 * a malformed request will fail identically no matter how long we wait.
 */
const TEXT_STATUS_RE = new RegExp(
    String.raw`(?:\[|\bHTTP\/?[\d.]*\s*|\bstatus(?:\s*code)?\s*[:=]?\s*|\bcode\s*[:=]?\s*)(?:500|502|503|504)\b` +
    String.raw`|\b(?:500|502|503|504)\s+(?:status code|internal|bad gateway|service unavailable|gateway)`, 'i');

export function isTransientServerError(error) {
    const status = Number(error?.status ?? error?.response?.status);
    const msg = String(error?.message || '');
    if ([500, 502, 503, 504, 408].includes(status)) return true;
    // Some clients surface the status only inside the message text — but only as
    // a status: "[503 Service Unavailable]", "HTTP 502", "500 status code". A bare
    // number used to be enough, so "max_tokens must be at most 500" or "input of
    // 503 tokens" read as an outage and a request that could never succeed was
    // retried for over a minute.
    if (TEXT_STATUS_RE.test(msg)) return true;
    if (/service unavailable|internal (server )?error|bad gateway|gateway time-?out|overloaded|experiencing high demand/i.test(msg)) return true;
    // Network-level blips that never reached the provider, or lost the answer
    // on its way back. Node's fetch reports every one of them as a bare
    // TypeError "fetch failed" with the real code on `cause`, and the Google
    // client throws that as it is — so it used to end the run outright: on
    // Crystal Society, after five and a half minutes of waiting, with the retry
    // for a 503 a minute earlier having worked. The OpenAI client wraps the same
    // thing as APIConnectionError.
    const code = error?.code || error?.cause?.code;
    if (['ECONNRESET', 'ETIMEDOUT', 'ECONNREFUSED', 'EAI_AGAIN', 'EPIPE'].includes(code)) return true;
    if (/^UND_ERR_(SOCKET|CONNECT_TIMEOUT|HEADERS_TIMEOUT|BODY_TIMEOUT|CLOSED)$/.test(String(code || ''))) return true;
    if (error?.name === 'APIConnectionError') return true;
    return /\bfetch failed\b/i.test(msg);
}

/**
 * What went wrong, in one short line for the retry log.
 *
 * The Google client puts the whole request address first — "[GoogleGenerativeAI
 * Error]: Error fetching from https://generativelanguage.googleapis.com/v1beta/
 * models/gemini-3.7-flash:generateContent: [503 Service Unavailable] This model
 * is currently experiencing high demand…" — and the log line used to keep its
 * first 120 characters, which is the address and nothing else. An overloaded
 * model, a dropped connection and a timeout all read the same: "Error fetching
 * from https://…", which looks like Google not working at all.
 */
export function failureSummary(error) {
    let msg = String(error?.message || error || '')
        .replace(/^\[GoogleGenerativeAI Error\]:\s*/, '')
        .replace(/^Error fetching from \S+?(?::(?:stream)?[gG]enerateContent(?:\?\S*)?)?:\s+/, '')
        .replace(/^Error fetching from \S+\s*$/, '')
        .trim();
    const status = Number(error?.status ?? error?.response?.status);
    if (status && !msg.includes(String(status))) msg = `HTTP ${status}${msg ? ` ${msg}` : ''}`;
    const cause = error?.cause?.code || error?.code;
    if (cause && !msg.includes(cause)) msg = `${msg || 'network error'} (${cause})`;
    return (msg || 'no reason given').slice(0, 200);
}

/**
 * Rewrite a failed invoke() error so the log shows the real cause.
 *
 * The worst offender: when the Gemini API returns zero candidates (its content
 * filter blocked the text, or the answer was cut off), langchain-core crashes
 * on `.generations[0][0].message` with a bare "Cannot read properties of
 * undefined (reading 'message')" and the actual reason never reaches the log.
 * We disable the filters via safetySettings, but Gemma models have a fixed
 * filter that ignores those settings, so books with rough scenes still hit this.
 */
export function explainInvokeError(error, provider, model) {
    // 429 / quota: annotate with structured fields so the invoke Proxy can wait
    // out the retryDelay, and give the log a plain-language reason.
    const rl = parseRateLimit(error);
    if (rl) {
        error.rateLimited = true;
        error.retryDelayMs = rl.retryDelayMs;
        error.quotaId = rl.quotaId;
        error.oversizedPrompt = rl.oversized;
        const quotaTxt = rl.quotaId ? ` (quota: ${rl.quotaId})` : '';
        if (rl.oversized) {
            error.message = `[${model}] The prompt is larger than this model's per-minute input allowance` +
                `${quotaTxt}. Waiting will not help — one request cannot fit in a window it exceeds on its own. ` +
                `Lower pipeline.bookCallTokenBudget so the size is caught before the call, or move to a paid tier.`;
            return error;
        }
        const waitTxt = rl.retryDelayMs ? `; API asks to retry after ${Math.round(rl.retryDelayMs / 1000)}s` : '';
        error.message = `[${model}] Rate limit hit — HTTP 429${quotaTxt}${waitTxt}. ` +
            `Lower maxRPM in settings or wait for the quota window to reset.`;
        return error;
    }

    // Transient provider outage: flag it so the invoke Proxy waits it out.
    if (isTransientServerError(error)) {
        error.transient = true;
        return error;
    }

    if (provider === 'google' && error instanceof TypeError && error.message.includes("reading 'message'")) {
        const gemmaHint = /gemma/i.test(model)
            ? ' Gemma models have a built-in content filter that cannot be disabled — switch this project to a Gemini model to translate this chunk.'
            : '';
        const e = new Error(
            `[${model}] Google API returned an empty response (0 candidates). ` +
            `This usually means its content filter blocked the text of this chunk.${gemmaHint}`
        );
        // The message said "blocked" but the flag was missing, so callers that
        // decide by the flag — every stage that skips a refused chunk instead of
        // aborting — treated this path as an unknown error and died. The
        // diagnostics subclass normally gets there first; this is the fallback
        // for when it does not, and it has to agree with it.
        e.contentBlocked = true;
        e.cause = error;
        return e;
    }
    // Generic case: append provider details that `error.message` alone hides.
    const details = [
        error.status && `status=${error.status}`,
        error.code && `code=${error.code}`,
        error.errorDetails && `details=${JSON.stringify(error.errorDetails)}`,
    ].filter(Boolean).join(', ');
    if (details) error.message += ` (${details})`;
    return error;
}

// Provider id → the config block that holds its settings.
export const PROVIDER_CONFIG_KEY = {
    local: 'logic_model',
    google: 'google_model',
    groq: 'groq_model',
};

/**
 * A provider that exists only inside book_model: an OpenAI-compatible endpoint
 * with its own address and key. It is deliberately absent from
 * PROVIDER_CONFIG_KEY — it has no global block to be the active provider from,
 * and chunk-by-chunk work must not be able to select it by accident.
 */
export const BOOK_OWN_PROVIDER = 'openai';

/**
 * The fields of book_model that belong to its own endpoint alone. They stay
 * saved when another provider is chosen, so switching back finds them, and must
 * not reach that other one: a Mistral key kept there went to Google in place of
 * Google's own.
 */
export const BOOK_OWN_FIELDS = ['baseUrl', 'apiKey', 'chatTokens'];

/**
 * The providers book_model may name that no other block can: its own endpoint,
 * and the command-line agents on their subscriptions (core/cli_agents.js). An
 * agent takes no address and no key — it is signed in on its own — and its model
 * is the one of its block, agy.model or claude.model; book_model.modelName stays
 * the API's. Google does not support wrapping agy on consumer plans.
 */
export const BOOK_ONLY_PROVIDERS = [BOOK_OWN_PROVIDER, ...AGENTS];

/**
 * How large one whole-book call may be. pipeline.bookCallTokenBudget is what a
 * free API tier takes in a minute; an agent has no such quota, only its window
 * (its block's bookTokenBudget) — with agy lower for a model that counts the
 * same text as more tokens (agy.bookTokenBudgetClaude).
 */
export function bookCallBudget() {
    const route = llmManager.bookRoute;
    const { provider, conf } = llmManager.getBookSettings();
    if (!isAgent(provider)) {
        // A provider chosen for this run brings its own limit, where it has one.
        const own = route ? Number(conf.chatTokens) || 0 : 0;
        return own || config.pipeline.bookCallTokenBudget;
    }
    if (provider !== 'agy') return Number(config[provider]?.bookTokenBudget) || 500000;
    return isCountedLarger(conf.modelName)
        ? Number(config.agy?.bookTokenBudgetClaude) || 500000
        : Number(config.agy?.bookTokenBudget) || 800000;
}

/**
 * Run `fn` with whole-book calls going another way than the settings say:
 * { via: 'cli' | 'api', agent, provider, model, effort }, as a book's delivery tabs choose
 * it. The route is set for the call and taken back after, so one process can
 * weigh a call for several routes (the GUI server does, before it starts one).
 */
export function withBookRoute(route, fn) {
    const before = llmManager.bookRoute;
    llmManager.setBookRoute(route);
    try { return fn(); } finally { llmManager.setBookRoute(before); }
}

/**
 * A model whose own tokenizer counts a text as more tokens than ours does:
 * Claude and GPT through agy. Measured on Claude Sonnet 5.5, about 1.7 times
 * (Gemini: about 1.15).
 */
export function isCountedLarger(model) {
    return /^(claude|gpt)/i.test(String(model || ''));
}

/**
 * A command-line agent behind the same `invoke` the API clients have, so every
 * whole-book stage runs through it unchanged. Each call is a conversation of
 * its own: these calls are single questions, not chats. The messages are sent
 * as one, system first, as they are carried to a web console by hand.
 */
class AgentBookClient {
    constructor(agent, conf) {
        this.agent = agent;
        this.model = conf.modelName || config[agent]?.model;
        // agy's level is part of its model's name.
        this.effort = agent === 'agy' ? undefined : conf.effort;
    }

    async invoke(messages) {
        const text = (Array.isArray(messages) ? messages : [messages]).map(m => {
            const content = typeof m === 'string' ? m : m?.content;
            return Array.isArray(content) ? content.map(p => p?.text || '').join('') : String(content ?? '');
        }).join('\n\n');
        const { turns } = await agentChat(this.agent, [text], { model: this.model, effort: this.effort, log: (line) => console.log(`[${this.agent}] ${line}`) });
        // Half an answer would be read as a whole one.
        if (turns[0].cut) throw new Error(`${this.agent}: the answer stopped at the output limit`);
        const { response, usage } = turns[0];
        const input = (usage.input_tokens || 0) + (usage.cache_read_tokens || 0);
        const output = usage.output_tokens || 0;
        return { content: response, usage_metadata: { input_tokens: input, output_tokens: output, total_tokens: input + output } };
    }
}

/** Is the whole-book profile turned on at all? */
export function bookModelEnabled() {
    return config.book_model?.enabled !== false;
}

/**
 * A failed call in terms someone can act on.
 *
 * The raw messages are not usable as they are. A non-ASCII API key surfaces from
 * the Google SDK as "Cannot convert argument to a ByteString because the
 * character at index 0 has a value of 1053" — which names neither the key nor
 * the request — and an unreachable server as a bare "Connection error." with no
 * hint of the address it failed to reach.
 */
export function explainCallFailure(error, provider, conf) {
    const raw = String(error?.message || error);
    const where = `${provider}/${conf?.modelName || '?'}` + (conf?.baseUrl ? ` (${conf.baseUrl})` : '');

    if (/ByteString|API key not valid|api[_ -]?key|UNAUTHENTICATED|PERMISSION_DENIED|\b40[13]\b/i.test(raw)) {
        return `${where}: the API key is missing or wrong. Check it in Settings. [${raw}]`;
    }
    if (/Connection error|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|fetch failed|socket hang up|timeout/i.test(raw)) {
        return `${where}: nothing answered. Is the server running and the address right? [${raw}]`;
    }
    if (/unexpected model name|model.*not found|\b404\b/i.test(raw)) {
        return `${where}: the provider does not recognise this model name. [${raw}]`;
    }
    return `${where}: ${raw}`;
}

/**
 * Build a raw LangChain chat client for a provider from a plain config block.
 * No rate limiter, no shared state — used both by the runtime (LLMClient) and
 * the GUI "test" endpoint, so client construction lives in one place.
 * @param {'local'|'google'|'groq'} provider
 * @param {object} conf provider config block (modelName, apiKey, baseUrl, ...)
 */
// Gemini's thinking levels, as book_model.thinkingLevel spells them.
const THINKING_LEVELS = new Set(['low', 'medium', 'high']);

/**
 * Let a request wait for its answer as long as its own timeout says.
 *
 * Node's fetch gives up when no answer has begun within five minutes, whatever
 * timeout the caller set, and says only "fetch failed". A call that is not
 * streamed answers when the model has finished, and a large one that thinks
 * first takes longer: on 30 November one went round that loop for half an hour,
 * a failure exactly 300 seconds after every start. The agent behind fetch is
 * reachable only under this symbol, which undici keeps for sharing it.
 */
let fetchLimitLifted = false;
function liftFetchLimit() {
    if (fetchLimitLifted) return;
    fetchLimitLifted = true;
    try {
        void new Response('');   // loads undici where it is loaded on first use
        const key = Symbol.for('undici.globalDispatcher.1');
        const Agent = globalThis[key]?.constructor;
        if (Agent) globalThis[key] = new Agent({ headersTimeout: 3600000, bodyTimeout: 3600000 });
    } catch { /* another runtime: its own limit stands */ }
}

export function createRawClient(provider, conf) {
    if (isAgent(provider)) return new AgentBookClient(provider, conf);
    liftFetchLimit();
    if (provider === 'google') {
        return new ChatGoogleGenerativeAIWithDiagnostics({
            apiKey: conf.apiKey,
            model: conf.modelName, // @langchain/google-genai expects `model`, not `modelName`
            temperature: conf.temperature,
            maxOutputTokens: conf.maxOutputTokens,
            safetySettings: GEMINI_SAFETY_SETTINGS,
            // Retrying is the invoke proxy's job, and it knows things this client
            // does not: that a prompt larger than the per-minute input window
            // fails however long one waits, and how long the API asked to wait.
            // Left at LangChain's default of 6, every 429 and 5xx was retried
            // here first, with its own backoff, before the proxy saw anything —
            // an oversized whole-book call went out seven times and spent seven
            // of twenty daily requests learning what the first one said.
            maxRetries: 0,
            requestTimeout: conf.timeout,
            // Only the book profile carries it; a model that does not think
            // refuses the field, so it is sent only when somebody set it.
            ...(THINKING_LEVELS.has(String(conf.thinkingLevel || '').toLowerCase())
                ? { thinkingConfig: { thinkingLevel: String(conf.thinkingLevel).toUpperCase() } } : {}),
        });
    }
    if (provider === 'groq' || provider === BOOK_OWN_PROVIDER) {
        // Groq exposes an OpenAI-compatible endpoint. We route it through
        // ChatOpenAI (same reliable client as local) instead of @langchain/groq,
        // whose groq-sdk path hangs/retries on "Premature close" with reasoning models.
        // The book profile's own endpoint is the same shape, minus the default
        // address: pointing it somewhere is the entire reason it exists.
        const timeoutMs = conf.timeout || 300000;
        if (provider === BOOK_OWN_PROVIDER && !conf.baseUrl) {
            throw new Error('book_model uses the "openai" provider but no baseUrl is set — ' +
                'give it the address of an OpenAI-compatible endpoint, or pick another provider.');
        }
        return new ChatOpenAIWithDiagnostics({
            // A self-hosted endpoint usually wants no key, but the client
            // refuses to start without one and blames "Missing credentials",
            // which reads as an authentication problem rather than a placeholder
            // problem. The local slot carries the same stand-in by default.
            apiKey: conf.apiKey || 'sk-no-key-required',
            modelName: conf.modelName,
            temperature: conf.temperature,
            streamUsage: true, // ask for token usage in the (streamed) response
            maxRetries: 0,
            timeout: timeoutMs,
            configuration: {
                baseURL: conf.baseUrl || 'https://api.groq.com/openai/v1',
                timeout: timeoutMs,
                maxRetries: 0,
            },
        });
    }
    // local / openAI-compatible endpoint
    const timeoutMs = conf.timeout;
    const local = new ChatOpenAIWithDiagnostics({
        apiKey: conf.apiKey,
        configuration: {
            baseURL: conf.baseUrl,
            timeout: timeoutMs,
            maxRetries: 0,
        },
        timeout: timeoutMs,
        maxRetries: 0,
        streaming: true,
        streamUsage: true, // include token usage in the final streamed chunk
        modelName: conf.modelName,
        temperature: conf.temperature,
    });
    // Nothing here asks for a maximum, so the server's own limit is the one
    // that stops a runaway answer — for llama.cpp, the context size.
    local.limitHint = 'For a local server the ceiling is its context size (n_ctx in llama.cpp), not a setting here.';
    return local;
}

class LLMClient {
    constructor() {
        // Where whole-book calls go for this run, if not as book_model says (setBookRoute).
        this.bookRoute = null;
        this.clients = {
            logic: null,
            book: null
        };
        // Default provider comes from config (GUI settings); --model overrides it.
        this.provider = config.activeProvider || 'local'; // 'local' | 'google' | 'groq'
    }

    /** Human-readable model name of the active provider (for disclaimers, logs). */
    getModelName() {
        const conf = config[PROVIDER_CONFIG_KEY[this.provider]] || config.logic_model;
        return conf.modelName;
    }

    /**
     * Settings for whole-book calls: the book_model block laid over the config
     * of the provider it names, so connection details (apiKey, baseUrl) are
     * inherited and only what differs has to be filled in.
     */
    getBookSettings(providerOverride) {
        const book = config.book_model || {};
        const route = providerOverride ? null : this.bookRoute;
        const provider = providerOverride
            || (route ? (route.via === 'cli' ? route.agent || (isAgent(book.provider) ? book.provider : DEFAULT_AGENT) : route.provider || (isAgent(book.provider) ? book.apiProvider || 'google' : book.provider)) : null)
            || book.provider || this.provider;
        if (!PROVIDER_CONFIG_KEY[provider] && !BOOK_ONLY_PROVIDERS.includes(provider)) {
            throw new Error(`Invalid provider in book_model: "${provider}". ` +
                `Expected one of: ${[...Object.keys(PROVIDER_CONFIG_KEY), ...BOOK_ONLY_PROVIDERS].join(', ')}.`);
        }
        // The book profile's own endpoint inherits nothing: its whole point is to
        // be a different machine from the one doing the chunk-by-chunk work.
        // Nor does an agent, which has no connection settings to inherit.
        const base = BOOK_ONLY_PROVIDERS.includes(provider) ? {} : (config[PROVIDER_CONFIG_KEY[provider]] || {});
        const conf = { ...base };
        for (const [key, value] of Object.entries(book)) {
            if (key === 'provider' || key === 'apiProvider') continue;
            if (provider !== BOOK_OWN_PROVIDER && BOOK_OWN_FIELDS.includes(key)) continue;
            if (value !== undefined && value !== null && value !== '') conf[key] = value;
        }
        // An agent's model is its block's, the one setting the chat route uses
        // too, so choosing an agent does not overwrite the model kept for the API.
        if (isAgent(provider)) conf.modelName = config[provider]?.model || conf.modelName;
        // Another provider named than the profile's brings its own model, unless
        // the route names one: the profile's name would mean nothing there. With
        // the profile on an agent, its modelName is the one kept for Google's API.
        if (route?.provider && route.provider !== book.provider && PROVIDER_CONFIG_KEY[route.provider]) conf.modelName = config[PROVIDER_CONFIG_KEY[route.provider]].modelName;
        if (route?.model) conf.modelName = route.model;
        if (route?.effort && isAgent(provider)) conf.effort = route.effort;
        return { provider, conf };
    }

    /**
     * Send whole-book calls another way than book_model says, for this run:
     * { via: 'cli' | 'api', agent, provider, model, effort }, or null for the settings' way.
     * The book client made before is dropped, so the next call takes the route.
     */
    setBookRoute(route) {
        this.bookRoute = route || null;
        this.clients.book = null;
    }

    /**
     * Where a chat sent by API goes: the large model's profile, on a provider
     * that has an API. With the large model on an agent that is Google, whose model
     * name book_model keeps for this. Another provider chosen for the chat
     * alone brings its own model with it — the profile's name would mean
     * nothing there.
     */
    getChatSettings({ provider, model, effort } = {}) {
        const book = config.book_model || {};
        const own = isAgent(book.provider) ? book.apiProvider || 'google' : book.provider || this.provider;
        const chosen = provider || own;
        if (isAgent(chosen)) throw new Error(`${chosen} is not an API provider.`);
        const { conf } = this.getBookSettings(chosen);
        if (chosen !== own && PROVIDER_CONFIG_KEY[chosen]) conf.modelName = config[PROVIDER_CONFIG_KEY[chosen]].modelName;
        if (model) conf.modelName = model;
        if (effort) conf.thinkingLevel = effort;
        return { provider: chosen, conf };
    }

    /** The client for such a chat, kept while the same one is asked for. */
    getChatClient(opts = {}) {
        const { provider, conf } = this.getChatSettings(opts);
        const key = JSON.stringify([provider, conf.modelName, conf.thinkingLevel]);
        if (this.chat?.key !== key) this.chat = { key, client: this.makeClient(provider, conf, 'chat') };
        return this.chat.client;
    }

    setProvider(provider) {
        if (provider !== 'local' && provider !== 'google' && provider !== 'groq') {
            throw new Error(`Invalid provider: ${provider}`);
        }
        this.provider = provider;
        // Reset the chunk-level client so the new provider takes effect. The
        // book client is untouched: it carries its own provider and must not
        // follow --model or the GUI's active-provider switch.
        this.clients.logic = null;
        console.log(`[LLM] Provider set to: ${this.provider}`);
    }

    /**
     * Get or initialize the requested client type.
     * @param {'logic'|'book'} type  'logic' — per-chunk work on the active
     *   provider; 'book' — whole-book calls on the book_model profile.
     */
    getClient(type) {
        if (this.clients[type]) {
            return this.clients[type];
        }

        if (type !== 'logic' && type !== 'book') {
            throw new Error(`Unknown client type: ${type}`);
        }

        const { provider, conf } = type === 'book'
            ? this.getBookSettings()
            : { provider: this.provider, conf: config[PROVIDER_CONFIG_KEY[this.provider]] || config.logic_model };
        this.clients[type] = this.makeClient(provider, conf, type);
        return this.clients[type];
    }

    /** A provider's client with the rate limit, the retries and the accounting around it. */
    makeClient(provider, conf, type) {
        const rpm = conf.maxRPM || 0;
        console.log(`[LLM] Initializing ${provider.toUpperCase()} ${type} client (${conf.modelName}) with RPM=${rpm}...`);
        const rawClient = createRawClient(provider, conf);

        // Wrap with Rate Limiter
        const limiter = new RateLimiter(rpm);

        // Capture identity for usage accounting (proxy closure can't read `this`).
        // Note this is the client's own provider, not necessarily the active one:
        // a book client may run on Google while chunks go to a local server.
        const model = conf.modelName;

        // Proxy to intercept 'invoke' calls
        return new Proxy(rawClient, {
            get(target, prop, receiver) {
                if (prop === 'invoke') {
                    return async function (...args) {
                        // Wait out short-lived 429s (a per-minute quota clears by
                        // waiting the retryDelay the API returns). A multi-minute
                        // delay (per-day quota) won't clear soon, so we surface it
                        // to the caller instead of blocking the whole run.
                        const MAX_RATE_RETRIES = 3;
                        const MAX_WAIT_MS = 65000;
                        // A provider outage gets its own budget: four quick
                        // retries (5s, 10s, 20s, 40s) for a blip, then a minute
                        // at a time for a longer one. Four were all there was,
                        // and measured over every run log they were not enough:
                        // of 114 outages 102 passed within them, and the other
                        // 12 ended the run after two to eight minutes — while
                        // the fourth retry still rescued five, so the outages
                        // were ending, not permanent. Ten more minutes costs
                        // nothing a dead run does not cost more, and losing a
                        // stage is worse than waiting — especially on book-level
                        // calls, where an abort costs one of 20 daily slots.
                        const QUICK_TRANSIENT_RETRIES = 4;
                        const MAX_TRANSIENT_RETRIES = QUICK_TRANSIENT_RETRIES + 10;
                        const LONG_OUTAGE_WAIT_MS = 60000;
                        //
                        // Each kind of failure counts against its own budget.
                        // They used to share the loop counter, so two 503s
                        // spent two of the three rate-limit retries as well, and
                        // a 429 that followed an outage was given up on early.
                        let rateAttempts = 0;
                        let transientAttempts = 0;
                        let inputWindowWaited = false;
                        let response;
                        for (;;) {
                            await limiter.waitForToken();
                            try {
                                response = await target.invoke(...args);
                                break;
                            } catch (rawError) {
                                const error = explainInvokeError(rawError, provider, model);
                                // A prompt bigger than the per-minute input
                                // window fails identically however long we wait,
                                // and the waiting is not free: four attempts on
                                // Morphotrophic cost eight minutes to learn
                                // nothing the first attempt had not already said.
                                //
                                // But the same refusal also comes when the window
                                // is merely full: a 5,000-token check on Crystal
                                // Society was refused after three retries of a 500
                                // had spent the minute's input, with the API
                                // asking for a 33-second wait — and treated as
                                // hopeless, it ended the run. The window's size is
                                // not in the answer, so the two are told apart by
                                // waiting once: refused again after the window has
                                // emptied, the prompt is too big on its own.
                                if (error.oversizedPrompt) {
                                    const waitMs = error.retryDelayMs ?? 60000;
                                    if (inputWindowWaited || waitMs > MAX_WAIT_MS) throw error;
                                    inputWindowWaited = true;
                                    console.warn(`[LLM] [${model}] The per-minute input-token quota is full` +
                                        `${error.quotaId ? ` (quota: ${error.quotaId})` : ''}. Waiting ${Math.round(waitMs / 1000)}s once — ` +
                                        `if this prompt alone is over the limit, it will be refused again.`);
                                    await new Promise(r => setTimeout(r, waitMs));
                                    continue;
                                }
                                if (error.rateLimited && rateAttempts < MAX_RATE_RETRIES) {
                                    const waitMs = error.retryDelayMs ?? (rateAttempts + 1) * 10000;
                                    if (waitMs <= MAX_WAIT_MS) {
                                        rateAttempts++;
                                        console.warn(`[LLM] ${error.message} Waiting ${Math.round(waitMs / 1000)}s, retry ${rateAttempts}/${MAX_RATE_RETRIES}...`);
                                        await new Promise(r => setTimeout(r, waitMs));
                                        continue;
                                    }
                                }
                                if (error.transient && transientAttempts < MAX_TRANSIENT_RETRIES) {
                                    const long = transientAttempts >= QUICK_TRANSIENT_RETRIES;
                                    const waitMs = long ? LONG_OUTAGE_WAIT_MS : 5000 * Math.pow(2, transientAttempts);
                                    transientAttempts++;
                                    if (transientAttempts === QUICK_TRANSIENT_RETRIES + 1) {
                                        console.warn(`[LLM] [${model}] A longer outage: retrying once a minute for up to ` +
                                            `${MAX_TRANSIENT_RETRIES - QUICK_TRANSIENT_RETRIES} minutes before giving up.`);
                                    }
                                    console.warn(`[LLM] [${model}] Provider is temporarily unavailable: ${failureSummary(error)}. ` +
                                        `Waiting ${Math.round(waitMs / 1000)}s, retry ${transientAttempts}/${MAX_TRANSIENT_RETRIES}...`);
                                    await new Promise(r => setTimeout(r, waitMs));
                                    continue;
                                }
                                throw error;
                            }
                        }
                        // Gemini (@langchain/google-genai) returns content as an
                        // array of parts; OpenAI-compatible providers return a
                        // plain string. Normalize to a string so all callers
                        // (extractFromTags, etc.) can rely on String methods.
                        if (response && Array.isArray(response.content)) {
                            response.content = response.content
                                .filter(part => part && part.type === 'text')
                                .map(part => part.text)
                                .join('');
                        }
                        try {
                            const usage = extractUsage(response);
                            if (usage) usageTracker.record({ provider, model, ...usage });
                        } catch { /* usage accounting must never break a translation */ }
                        return response;
                    };
                }
                return Reflect.get(target, prop, receiver);
            }
        });
    }
}

export const llmManager = new LLMClient();
