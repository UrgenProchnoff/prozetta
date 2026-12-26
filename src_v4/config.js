import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const defaults = {
    // Active LLM provider used when no --model override is passed on the CLI.
    // One of: 'local' | 'google' | 'groq' (the other-service card). Set on the
    // settings page.
    //
    // Google, because that is the road the README and the guide send a newcomer
    // down: a free key and nothing to install. It was 'local', whose address and
    // model come filled in by default — so the readiness card on a fresh install
    // said "everything is filled in, you can translate" about a server that was
    // not there. With Google it says the one true thing: the key is missing.
    activeProvider: 'google',

    // How a new book is translated: 'chat' — prepared and translated in batches
    // in one chat of a model with a 1M window (docs/CHAT.*); 'chunks' — the
    // pipeline, chunk by chunk. Each project keeps its own and can switch.
    defaultMode: 'chat',

    // --- The program itself, rather than the translation ---
    app: {
        // Once a day, ask GitHub whether the top of the repository is newer than
        // the build being run, and put a quiet mark in the footer if it is. A
        // release is a ZIP, and a ZIP has no way of learning that it has been
        // superseded — its owner keeps running August's build into September
        // because nothing ever tells them otherwise.
        //
        // Nothing is downloaded and nothing is sent: one anonymous GET to the
        // repository the program itself came from. Set false and it never asks.
        checkUpdates: true,
    },

    // --- Translation language settings ---
    // These are the defaults for CLI runs and for new projects created in the GUI.
    // Per-project values are stored in <prefix>_project_state.json metadata at
    // extraction; precedence at run time is: CLI flag > project metadata > these.
    translation: {
        // Language the pipeline translates INTO. Free-form string injected into
        // the prompts, so write it in the form that fits promptLang
        // (e.g. "немецкий" for promptLang 'ru', "German" for 'en').
        targetLanguage: 'русский',
        // Suffix for the exported file: <prefix>_<langSuffix>.txt
        langSuffix: 'rus',
        // Language of the model INSTRUCTIONS (the prompt templates), not the
        // target. One of: 'ru' | 'en'. Toggle in the GUI settings page.
        promptLang: 'ru',
    },

    logic_model: {
        baseUrl: 'http://127.0.0.1:8007/v1',
        apiKey: 'sk-no-key-required',
        modelName: 'qwen3.5-35b',
        timeout: 400000,
        temperature: 0.6,
        maxRPM: 10, // Local is usually fast
        // How large a chat sent here by API may grow, and so one request of it,
        // in tokens; 0 is the limit common to all, pipeline.bookCallTokenBudget.
        // Each provider has its own: a server at home has the window it was
        // started with, a free key what it takes in a minute. Set it some
        // 10-15% under the window, as models count a text larger than we do.
        chatTokens: 0
    },
    google_model: {
        apiKey: process.env.GOOGLE_API_KEY,
        // A book is hundreds of calls — 169 chunks at two or three each for
        // Morphotrophic — and the free Gemini Flash models allow 20 a day. Gemma
        // allows 14,400, which is what makes "the free tier is enough for a book"
        // true. Its content filter cannot be switched off, so a book with rough
        // scenes may have chunks refused; those are marked and can be finished
        // on another model.
        modelName: 'gemma-4-31b-it',
        // A hung call waits this long before it is given up. Only enforced since
        // the Google client was given the timeout at all, and twenty minutes for
        // one chunk was long enough to look like a frozen run.
        timeout: 600000,
        // The same as the other providers. The same model writes the translation
        // and grades it in JSON, and 0.9 was the highest setting anywhere here.
        temperature: 0.6,
        // Gemma's free tier allows 30 requests but only 16,000 tokens a minute,
        // and a chunk call carries several thousand; the tokens run out first.
        maxRPM: 4,
        // Reasoning counts against this on models that think before answering,
        // and 8192 cut answers off with MAX_TOKENS.
        maxOutputTokens: 32768,
        chatTokens: 0 // as in logic_model
    },
    // Any OpenAI-compatible endpoint: OpenRouter, Together, NVIDIA NIM, a vLLM
    // of your own. The default address is one such service rather than a
    // recommendation — the field is there to be replaced.
    // The group keeps its old name because it is the name in everyone's saved
    // settings; what a person types is --model=custom and CUSTOM_API_KEY.
    groq_model: {
        baseUrl: 'https://api.groq.com/openai/v1',
        apiKey: process.env.CUSTOM_API_KEY || process.env.GROQ_API_KEY,
        modelName: 'moonshotai/kimi-k2-instruct-0905',
        timeout: 300000,
        temperature: 0.7,
        maxRPM: 10, // Conservative for a free tier
        chatTokens: 0 // as in logic_model
    },

    // --- Whole-book calls ---
    // A separate profile for the passes that read the entire book in one go:
    // the cast of point-of-view characters and their dossiers, glossary
    // revision, cross-chunk review. Chunk-by-chunk work wants a fast, cheap
    // model; these want a large context window, so this profile carries its own
    // provider instead of following activeProvider.
    book_model: {
        // Whether whole-book passes are available at all. Off means the passport
        // and glossary-review stages refuse to run and the interface stops
        // offering them — a pipeline that only ever translates chunk by chunk
        // needs no large model, and should not be nagged about one it has not
        // configured.
        enabled: true,
        // 'local' | 'google' | 'groq' | 'openai' | 'agy' | 'claude'. The first three inherit their
        // connection from that provider's own block above, so a key entered once
        // does not have to be entered twice. 'openai' is this profile's own
        // OpenAI-compatible endpoint: it inherits nothing and uses the baseUrl
        // and apiKey below, so a rented large-context server can be pointed at
        // without disturbing the model that does the chunk-by-chunk work.
        // 'agy' runs these calls through the agy CLI on its subscription
        // (block agy below): no address, no key, and the model is agy.model —
        // modelName here stays the API's. Google does not support wrapping agy on
        // consumer plans: use at your own risk.
        provider: 'google',
        // The provider a request by API goes to while provider is 'agy': the
        // book's API tab, and a run told --book-via=api. Empty is Google, as it
        // was before this could be chosen. modelName below is its model.
        apiProvider: '',
        // Only for provider 'openai'; empty on the others means "inherit".
        baseUrl: '',
        apiKey: '',
        // Pinned on purpose rather than an alias like gemini-flash-latest: a
        // moving target would change what these passes produce without warning.
        modelName: 'gemini-3.7-flash',
        timeout: 1800000,
        // Low: these calls extract facts and produce structured answers, they
        // are not supposed to invent prose.
        temperature: 0.3,
        // Free-tier Gemini allows 250k tokens per minute, and a single
        // book-sized prompt already eats most of that — a second call inside the
        // same minute gets refused regardless of the requests-per-minute quota.
        maxRPM: 1,
        // The models' own ceiling. Book-level answers are meant to be compact (a
        // glossary diff, not a rewritten glossary), but a thinking model spends
        // this same allowance on its thinking before it writes a word, and a
        // truncated answer costs a whole call — at 16384 a high thinking level
        // would leave too little for the answer. The limit costs nothing unless
        // it is used.
        maxOutputTokens: 65536,
        // How hard the model thinks before it answers: '' leaves it to the
        // model, or 'low' | 'medium' | 'high'. Google only — passed as
        // thinkingConfig.thinkingLevel; the other providers ignore it. These
        // calls read a whole book once and are worth thinking over, but thinking
        // is output the answer has to share maxOutputTokens with.
        thinkingLevel: '',
        // As in logic_model, for provider 'openai' alone: the others have their own.
        chatTokens: 0,
    },

    // --- Pipeline parameters ---
    pipeline: {
        // Tokenizer: chunk sizes (in tokens)
        chunkBaseTokens: 500,       // Minimum tokens before starting a new chunk
        chunkOverflowTokens: 500,   // Additional tokens before splitting

        // Extraction
        extractionMaxRetries: 3,

        // Consolidation
        consolidationBatchSize: 30, // Terms per LLM batch
        consolidationMaxRetries: 3,

        // How much of a character's dossier reaches the translation prompt.
        // Measured on real passports, a dossier runs 127–228 tokens, so this is
        // headroom rather than a working limit — it exists only to stop one
        // enormous entry from crowding out the text being translated.
        dossierMaxTokens: 600,

        // Whole-book calls (passport, glossary review, translation review): how
        // many tokens one prompt may carry. The binding constraint is the
        // provider's tokens per minute, not the model's context window, and the
        // call is refused outright rather than truncated.
        //
        // What refuses these calls is the quota over INPUT alone —
        // GenerateContentInputTokensPerModelPerMinute-FreeTier — and the 429
        // names it as 250,000. The real ceiling is lower than the number it names.
        // Measured on gemini-3.8-flash free tier, October 2026, sizes as counted
        // by countTokens: 200,441 went through; 225,573 was refused three times,
        // once after six idle minutes; 238,864 of Russian text was refused too,
        // so the gap is not a matter of characters per token. The ceiling sits
        // between 200k and 225k, and this is the largest input seen accepted.
        //
        // An earlier measurement on gemini-3.7-flash had ~195,000 refused four
        // times, which is why this stood at 170,000. Quotas move; the error
        // message says which one refused, and the manual route is always open.
        //
        // No safety margin on top: the callers count the instructions as well as
        // the data, and the glossary review of Morphotrophic estimates 167,850
        // against the 167,852 the API charged. Raise this on a paid tier.
        bookCallTokenBudget: 200000,

        // Translation loop
        translationMaxRetries: 10,
        approvalScoreThreshold: 9.1,    // Score >= this + like=1 → approved
        redraftScoreThreshold: 7.5,     // Score < this OR like=0 → retranslate from scratch
        // A redraft repeats the very same draft call, so when the reviewer keeps
        // rejecting redrafts it is almost always a rules conflict, not a bad
        // translation (measured: one chunk burned 9 redrafts on a complaint the
        // human proofread later proved wrong). Cap redrafts separately from the
        // overall retry budget.
        translationMaxRedrafts: 3,
    },

    // --- Batch translation (core/batch_turns.js) ---
    // Many chunks per turn in one chat, the chat itself carrying what was
    // translated before. Measured on Halting State: Gemini 4 Hydrogen and Neon
    // translated fifteen chunks a turn with no shortening towards the end of a
    // turn; gemma-4-31b broke down in the same mode, at 0.6 as at 1.0.
    batch: {
        // Chunks per turn. Fifteen worked on Halting State; ten leaves the
        // model more attention per chunk at the chunk size below.
        size: 10,
        // The chunk size a book prepared for this route is cut at (tools/prep.js
        // init), in tokens: a chunk closes near it, at the end of a paragraph. Larger than chunk by chunk, since the chat carries the
        // context the small chunks were there to keep within reach; not much
        // larger, since a fix turn rewrites a whole chunk.
        chunkTokens: 5000,
        // When the chat is estimated to pass this many tokens, the next turn
        // opens a new one. For a model with a 1M window; set it lower for a
        // smaller one. The estimate already counts the next turn, its answer
        // and its reasoning, so the margin left is only for the estimate's
        // error — smallest when the console's count is reported on import
        // (--chat-tokens). Counted by our tokenizer, while Gemini counts the
        // same text as about 1.15 times as many (measured through agy,
        // 2026-12-03): 850k of ours is ~980k of Gemini's.
        epochTokens: 850000,
        // A new chat opens with the book translated so far, chunk by chunk —
        // original, then translation — as much of it as fits in this many
        // tokens, latest first. Whatever the old chat had besides (reasoning,
        // the per-chunk hints of past turns) is left behind. Half the threshold
        // leaves the new chat room for turns of its own. Fixes by API do without
        // (buildFixTurn, withBook).
        seedTokens: 300000,
        // A thinking model's reasoning stays in the chat, and nothing here sees
        // it: on Halting State with Neon at a high thinking level the console
        // showed 353k tokens where turns and answers came to 157k — about 49k a
        // turn. Counted per answered turn when deciding on a new chat; `import
        // --chat-tokens N` replaces it with what the console actually shows.
        thinkingPerTurn: 50000,
        // Give a new chat the whole glossary at its head, a line per word, and
        // each turn a short reminder, instead of full hints beside every chunk:
        // the model then knows a word in a form the glossary does not list. A
        // chat already open goes on the way it was opened.
        wholeGlossary: true,
        // Ask the model to write each answer to a file (a console with code
        // execution) instead of into the chat; the import picks the file up
        // from the downloads folder.
        answerToFile: false,
    },

    // --- A chat through the agy CLI (core/agy_chat.js) ---
    // What is otherwise pasted into a web console by hand, sent by the program
    // through Antigravity's command-line agent, on its subscription. Google does
    // not support wrapping agy in other programs on consumer plans: use at your
    // own risk.
    agy: {
        bin: 'agy',
        // `agy models` lists them; the suffix is the thinking level.
        model: 'gemini-4-neon-high',
        // agy compacts a conversation when it fills, and a compacted chat holds
        // a summary of the book instead of the book. Raised to near the 1M
        // window: every chat here is sized by the program, not left to grow.
        compactAt: '950K',
        // agy keeps only the first ~192 KB of a message (191,985 bytes measured
        // on 1.5.14, issue #1761 in its tracker) and drops the rest without a
        // word: the model sees "<truncated N bytes>", the run says SUCCESS. A
        // longer message is put into files the agent reads instead — its
        // read_file gives at most 800 lines and ~46 KB a call, so each part is
        // kept under both and is read whole in one call (core/agy_chat.js).
        // The largest whole-book call (passport, glossary review, translation
        // review) when book_model.provider is 'agy': its window less the
        // agent's own prompt and room for the answer, not a free tier's
        // per-minute quota (pipeline.bookCallTokenBudget). Every budget here is
        // counted by our tokenizer; measured through agy (2026-12-03) Gemini
        // counts the same text as ~1.15 times as many, so 800k of ours is
        // ~920k of Gemini's.
        bookTokenBudget: 800000,
        // The same for a Claude (or GPT) model through agy, whose tokenizer
        // counts a text as ~1.7 times ours: 192 KB of Polish sent as one
        // message was 55k of ours and ~95k of Claude Sonnet 5.5's. 500k of ours
        // is ~860k of Claude's; a ~490k context was measured to fit, the
        // window's real ceiling in agy was not.
        bookTokenBudgetClaude: 500000,
        inlineBytes: 150000,
        partBytes: 40000,
        partLines: 700,
    },

    // --- A chat through the claude CLI (core/claude_chat.js) ---
    // The same through Claude Code, on its subscription: the quota is the one
    // Claude Code itself spends.
    claude: {
        bin: 'claude',
        model: 'claude-sonnet-5-6',
        // low | medium | high | xhigh | max, as far as the model has them.
        effort: 'high',
        // Tokens at which claude would swap the conversation for a summary of
        // it. The whole window: a chat is kept under it by the program.
        compactAt: 1000000,
        // Reasoning and answer together.
        maxOutputTokens: 128000,
        // The largest whole-book call, by our tokenizer: Claude Sonnet 5.6 counts
        // a text as ~1.56 times as many (2026-12-24).
        bookTokenBudget: 500000,
    },
};

// --- GUI overrides ---
// Optional config.overrides.json (next to this file) is deep-merged over the
// defaults above. The GUI settings page writes only that file, so config.js
// stays the source of defaults and keeps env-based secrets intact.
function deepMerge(base, over) {
    const out = Array.isArray(base) ? [...base] : { ...base };
    for (const k of Object.keys(over || {})) {
        const v = over[k];
        if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object') {
            out[k] = deepMerge(out[k], v);
        } else {
            out[k] = v;
        }
    }
    return out;
}

function readOverrides() {
    try {
        const p = path.join(__dirname, 'config.overrides.json');
        if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf-8'));
    } catch (e) {
        console.warn(`[config] Failed to read config.overrides.json: ${e.message}`);
    }
    return {};
}

const config = deepMerge(defaults, readOverrides());

/**
 * Read the overrides again, into the same object everything already imported.
 *
 * A pipeline stage is its own process and reads the settings as it starts, but
 * the GUI server lives for days and imported this once. Settings saved in the
 * GUI reached every run and none of the server's own checks: a user who raised
 * pipeline.bookCallTokenBudget to 240,000 was still told a 233,000-token
 * review would not fit 170,000, and the button that would have run it stayed
 * disabled. The server calls this after every write of the overrides.
 */
export function reloadConfig() {
    const fresh = deepMerge(defaults, readOverrides());
    for (const key of Object.keys(config)) delete config[key];
    Object.assign(config, fresh);
    return config;
}

export default config;
