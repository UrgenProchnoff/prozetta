/**
 * The chat route (docs/CHAT.*): a book prepared and translated in batches in
 * one chat of a model with a 1M window.
 *
 * Nothing here talks to a model about a book. The work is done by the command-line tools —
 * tools/prep.js, batch.js, reference.js, glossary_prune.js — started as jobs the
 * way main.js stages are, so the monitor's log, Stop and the run log serve them
 * unchanged. What this adds is the part a person does when they carry the chat by
 * hand: the request handed over and the answer taken back, written to the file
 * the tool reads, under the name it expects.
 */
import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { jobManager } from '../jobs.js';
import { projectPaths } from '../../src_v4/core/paths.js';
import { chatEstimate, compressRange } from '../../src_v4/core/batch_turns.js';
import { VIAS, batchSettings } from '../../src_v4/core/chat_send.js';
import { ownTokenLimit } from '../../src_v4/core/api_chat.js';
import { syncPrepPovPrompt } from '../../src_v4/stages/03_passport.js';
import { modeChunkSize } from '../../src_v4/core/tokenizer.js';
import { llmManager, PROVIDER_CONFIG_KEY, BOOK_OWN_PROVIDER } from '../../src_v4/core/llm_client.js';
import config from '../../src_v4/config.js';
import { ROOT, TXT_DIR, app } from '../app.js';
import { validPrefix, statePath, readJson, writeJsonAtomic, resolveSourceFile, MODES, projectMode, chatJobOf } from '../helpers.js';

// --- the tools, and what the interface may pass them ---

/** The providers a chat can be sent to by API; agy is one of the large model's, and has no API. */
const API_PROVIDERS = [...Object.keys(PROVIDER_CONFIG_KEY), BOOK_OWN_PROVIDER];

const MODEL_NAME_MAX = 200;
const MODEL_NAME = new RegExp(`^[^\\s\\p{Cc}-][^\\p{Cc}]{0,${MODEL_NAME_MAX - 1}}$`, 'u');

const TOOLS = {
    prep: {
        script: 'src_v4/tools/prep.js',
        commands: {
            build: { reference: 'txt' },
            run: { via: VIAS, provider: API_PROVIDERS, model: 'model', effort: 'word' },
            apply: { replace: 'flag', 'min-chunks': 'int', only: ['glossary', 'passport', 'pov'] },
        },
    },
    reference: {
        script: 'src_v4/tools/reference.js',
        commands: {
            // The earlier book's translation is a positional argument here.
            build: { file: 'txt-positional', parts: 'int', book: 'flag', separate: 'flag' },
            run: { via: VIAS, provider: API_PROVIDERS, model: 'model', effort: 'word' },
            apply: { replace: 'flag' },
        },
    },
    prune: {
        script: 'src_v4/tools/glossary_prune.js',
        commands: {
            build: { target: 'int' },
            run: { via: VIAS, provider: API_PROVIDERS, model: 'model', effort: 'word' },
            apply: { replace: 'flag' },
        },
    },
    batch: {
        script: 'src_v4/tools/batch.js',
        commands: {
            run: { turns: 'int', size: 'int', fix: 'flag', 'new-chat': 'flag', 'same-chat': 'flag', 'no-summary': 'flag', via: VIAS, provider: API_PROVIDERS, model: 'model', effort: 'word', force: 'flag' },
            next: { size: 'int', from: 'int', 'new-chat': 'flag', 'same-chat': 'flag', force: 'flag' },
            fix: { size: 'int', 'new-chat': 'flag', 'same-chat': 'flag', force: 'flag' },
            import: { 'chat-tokens': 'int' },
            summary: {},
            drop: {},
        },
    },
};

/** The books in txt/, by file name: what an earlier book's translation is picked from. */
function txtFiles() {
    if (!fs.existsSync(TXT_DIR)) return [];
    return fs.readdirSync(TXT_DIR).filter(f => /\.txt$/i.test(f)).sort((a, b) => a.localeCompare(b));
}

/**
 * The command line for one tool command, from what the interface sent.
 *
 * @returns {string[]} the arguments after `node`
 * @throws {Error} on anything not on the list
 */
export function toolArgs(tool, command, prefix, options = {}) {
    const spec = TOOLS[tool]?.commands?.[command];
    if (!spec) throw new Error(`Unknown command: ${tool} ${command}`);
    const args = [TOOLS[tool].script, command, prefix];
    for (const [key, value] of Object.entries(options || {})) {
        const kind = spec[key];
        if (!kind) throw new Error(`${tool} ${command} takes no "${key}"`);
        if (value === undefined || value === null || value === '' || value === false) continue;
        if (kind === 'flag') {
            args.push(`--${key}`);
        } else if (kind === 'int') {
            const n = Number(value);
            if (!Number.isInteger(n) || n < 1) throw new Error(`"${key}" must be a whole number above zero`);
            args.push(`--${key}`, String(n));
        } else if (kind === 'word') {
            if (!/^[\w.:-]{1,80}$/.test(String(value))) throw new Error(`"${key}" holds characters it cannot`);
            args.push(`--${key}`, String(value));
        } else if (kind === 'model') {
            // A server names its models as it likes, a file's path or a name with
            // spaces included. No shell reads this; only a leading dash would
            // be taken for an option.
            if (!MODEL_NAME.test(String(value))) throw new Error(`Not a model name: "${String(value).slice(0, 80)}"`);
            args.push(`--${key}`, String(value));
        } else if (kind === 'txt' || kind === 'txt-positional') {
            const name = path.basename(String(value));
            if (!txtFiles().includes(name)) throw new Error(`No book "${name}" in txt/`);
            const file = path.join('txt', name);
            if (kind === 'txt') args.push(`--${key}`, file);
            else args.splice(3, 0, file);
        } else if (Array.isArray(kind)) {
            if (!kind.includes(value)) throw new Error(`"${key}" takes ${kind.join(' or ')}`);
            args.push(`--${key}`, String(value));
        }
    }
    if (spec.file === 'txt-positional' && !options?.file) {
        throw new Error('The earlier book\'s translation is needed');
    }
    return args;
}

// --- what has been done ---

const readMaybe = (file) => { try { return readJson(file); } catch { return null; } };

/**
 * One folder of requests and answers (prep, reference, prune): what was built,
 * which requests have their answer, and who carried them and at what size.
 */
function exchangeStatus(dir) {
    if (!fs.existsSync(dir)) return null;
    const files = fs.readdirSync(dir);
    const prompts = files.filter(f => /^prompt(_\d+)?\.txt$/.test(f))
        .sort((a, b) => (parseInt(a.slice(7)) || 0) - (parseInt(b.slice(7)) || 0));
    const answerOf = (p) => p.replace(/^prompt/, 'answer');
    const build = readMaybe(path.join(dir, 'build.json'));
    const chat = readMaybe(path.join(dir, 'chat.json'));
    const builtAt = Date.parse(build?.createdAt || '') || 0;
    return {
        build,
        // An answer older than the request it sits beside belongs to an earlier
        // build; the tools refuse it, and so is it shown.
        prompts: prompts.map(p => {
            const a = path.join(dir, answerOf(p));
            const has = fs.existsSync(a);
            return {
                name: p, answer: answerOf(p),
                chars: fs.statSync(path.join(dir, p)).size,
                answered: has && fs.statSync(a).mtimeMs >= builtAt - 1000,
                stale: has && fs.statSync(a).mtimeMs < builtAt - 1000,
            };
        }),
        sent: chat?.turns?.length ? {
            via: chat.via || 'cli',
            model: chat.model || null,
            turns: (chat.turns || []).length,
            context: chat.turns?.at(-1)?.context ?? null,
        } : null,
    };
}

/** The batch session as the monitor shows it. */
function batchStatus(prefix, chunks) {
    const p = projectPaths(ROOT, prefix);
    const session = readMaybe(p.batch);
    if (!session) return null;
    const files = fs.existsSync(p.batchDir) ? fs.readdirSync(p.batchDir) : [];
    const pad = n => String(n).padStart(3, '0');
    const summaries = files.map(f => /^summary_(\d+)\.txt$/.exec(f)?.[1]).filter(Boolean).map(Number).sort((a, b) => a - b);
    const turns = (session.turns || []).map(t => ({
        n: t.n, kind: t.kind || 'next', epoch: t.epoch, newChat: !!t.newChat,
        chunks: compressRange(t.chunks || []), count: (t.chunks || []).length,
        tokens: t.tokens || null,
        file: files.includes(`turn_${pad(t.n)}.txt`) ? `turn_${pad(t.n)}.txt` : null,
        answers: files.filter(f => new RegExp(`^answer_${pad(t.n)}[^/]*\\.txt$`).test(f)),
        importedAt: t.importedAt || null,
        accepted: t.result?.accepted?.length ?? null,
        refused: (t.result?.refused || []).map(r => ({ id: r.id, code: r.reason?.code || null })),
    }));
    // The same chat is of two sizes: an API is sent no reasoning. What an API
    // takes is its provider's, in apiStatus.
    const estimate = (settings) => (session.epoch ? chatEstimate(session, settings) : 0);
    const agent = batchSettings('cli');
    const lastHere = (session.turns || []).findLast(t => t.epoch === session.epoch && t.importedAt);
    // Who holds it: agy while every turn went through it, otherwise whoever
    // carried the last one.
    const via = session.conversations?.[session.epoch] ? 'cli' : lastHere?.via === 'api' ? 'api' : 'manual';
    const bare = estimate({ ...agent, noReasoning: true });
    return {
        epoch: session.epoch || 0,
        chat: {
            // No reasoning stayed in a chat an API carried, whichever tab looks at it.
            estimate: via === 'api' ? bare : estimate(agent), limit: agent.epochTokens,
            api: { estimate: bare },
            measured: session.chatReport?.epoch === session.epoch,
            via,
            closed: summaries.includes(session.epoch),
        },
        summaries,
        summaryPrompt: files.includes(`summary_prompt_${session.epoch}.txt`) ? `summary_prompt_${session.epoch}.txt` : null,
        redo: compressRange((session.redo || []).map(r => r.id)),
        // Chunks a turn as last given, { next, fix }: the card starts from them.
        sizes: session.sizes || {},
        turns: turns.slice(-30),
        turnCount: turns.length,
        translated: chunks.filter(c => c.translation).length,
        total: chunks.length,
    };
}

/**
 * The providers a chat can go to by API, each with its model, the chat size it
 * takes (`own` when set for it, 0 when it is the common one), the settings
 * group that is kept in, and what it still lacks; no keys.
 */
function apiStatus() {
    const of = (opts) => { try { return llmManager.getChatSettings(opts); } catch { return null; } };
    return {
        common: Math.min(Number(config.batch.epochTokens), Number(config.pipeline.bookCallTokenBudget)),
        // The way a book's large-model requests go until it chooses one: as the
        // large model's settings send them.
        defaultVia: config.book_model?.provider === 'agy' ? 'cli' : 'api',
        provider: of({})?.provider || 'google',
        providers: API_PROVIDERS.map(id => {
            const conf = of({ provider: id })?.conf || {};
            return {
                id, model: conf.modelName || '', group: PROVIDER_CONFIG_KEY[id] || 'book_model', own: ownTokenLimit({ provider: id }),
                missing: id === 'google' ? (conf.apiKey ? null : 'key') : (conf.baseUrl ? null : 'url'),
            };
        }),
    };
}

app.get('/api/projects/:prefix/chat', (req, res) => {
    const prefix = validPrefix(req, res);
    if (!prefix) return;
    const p = projectPaths(ROOT, prefix);
    const exists = fs.existsSync(statePath(prefix));
    let state = null;
    if (exists) {
        try { state = readJson(statePath(prefix)); }
        catch (e) { return res.status(500).json({ error: e.message }); }
    }
    const chunks = state?.chunks || [];
    const prep = exchangeStatus(path.join(p.dir, 'prep'));
    if (prep) prep.report = readMaybe(path.join(p.dir, 'prep', 'report.json'));
    res.json({
        exists,
        mode: exists ? projectMode(prefix, state.metadata) : (MODES.includes(config.defaultMode) ? config.defaultMode : 'chat'),
        delivery: state?.metadata?.delivery || null,
        api: apiStatus(),
        chunkSize: state?.metadata?.chunkSize || null,
        // What each mode cuts a book at, and whether a new cut is still possible:
        // a translation belongs to its chunk.
        modeSizes: { chat: modeChunkSize('chat'), chunks: modeChunkSize('chunks') },
        translatedAny: chunks.some(c => c.translation || c.history?.length),
        defaults: { chunkTokens: Number(config.batch.chunkTokens) || 5000, size: Number(config.batch.size) || 10,
            lang: config.translation.targetLanguage || '', suffix: config.translation.langSuffix || '' },
        source: exists ? null : resolveSourceFile(prefix),
        prep,
        reference: exchangeStatus(path.join(p.dir, 'reference')),
        prune: exchangeStatus(path.join(p.dir, 'prune')),
        batch: batchStatus(prefix, chunks),
        books: txtFiles(),
        job: chatJobOf(jobManager.getJob(prefix).args),
    });
});

app.post('/api/projects/:prefix/mode', (req, res) => {
    const prefix = validPrefix(req, res);
    if (!prefix) return;
    const mode = req.body?.mode;
    if (!MODES.includes(mode)) return res.status(400).json({ error: `mode must be ${MODES.join(' or ')}` });
    if (!fs.existsSync(statePath(prefix))) return res.status(404).json({ error: 'Project not found' });
    // The job saves the state as it goes, and would write the old mode back.
    if (jobManager.isRunning(prefix)) return res.status(409).json({ error: 'Этап выполняется — режим сменится после него' });
    try {
        const state = readJson(statePath(prefix));
        state.metadata = { ...(state.metadata || {}), mode };
        writeJsonAtomic(statePath(prefix), state);
        // Asked for: cut the book again at the new mode's size. Only while
        // nothing is translated; rechunk.js refuses otherwise, and keeps the
        // point-of-view map's edges as hard breaks.
        let rechunk = false;
        if (req.body?.rechunk && !(state.chunks || []).some(c => c.translation || c.history?.length)) {
            const args = ['src_v4/tools/rechunk.js', prefix];
            if (mode === 'chat') args.push('--tokens', String(Number(config.batch.chunkTokens) || 5000));
            jobManager.start(prefix, args, ROOT);
            rechunk = true;
        }
        res.json({ ok: true, mode, rechunk });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

/** How this book's chat requests are carried (web/ui/delivery.js): the tab, and what was chosen on it. */
app.post('/api/projects/:prefix/chat/delivery', (req, res) => {
    const prefix = validPrefix(req, res);
    if (!prefix) return;
    const { via, provider, models } = req.body || {};
    if (via !== 'manual' && !VIAS.includes(via)) return res.status(400).json({ error: `via must be manual, ${VIAS.join(' or ')}` });
    if (provider && !API_PROVIDERS.includes(provider)) return res.status(400).json({ error: `provider must be one of ${API_PROVIDERS.join(', ')}` });
    if (!fs.existsSync(statePath(prefix))) return res.status(404).json({ error: 'Project not found' });
    if (jobManager.isRunning(prefix)) return res.status(409).json({ error: 'Этап выполняется — выбор запишется после него' });
    const kept = Object.entries(models && typeof models === 'object' ? models : {})
        .filter(([k, v]) => /^(cli|api)\.\w{1,20}$/.test(k) && typeof v === 'string' && v).slice(0, 12).map(([k, v]) => [k, v.slice(0, MODEL_NAME_MAX)]);
    try {
        const state = readJson(statePath(prefix));
        const delivery = { via, ...(provider ? { provider } : {}), ...(kept.length ? { models: Object.fromEntries(kept) } : {}) };
        state.metadata = { ...(state.metadata || {}), delivery };
        writeJsonAtomic(statePath(prefix), state);
        res.json({ ok: true, delivery });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

/** Create the project from the book, in either mode: chunks only, no model. */
app.post('/api/projects/:prefix/chat/init', (req, res) => {
    const prefix = validPrefix(req, res);
    if (!prefix) return;
    if (jobManager.isRunning(prefix)) return res.status(409).json({ error: 'Этап уже выполняется для этого проекта' });
    if (fs.existsSync(statePath(prefix))) return res.status(409).json({ error: 'The project already exists' });
    const file = resolveSourceFile(prefix);
    if (!fs.existsSync(path.join(ROOT, file))) return res.status(404).json({ error: `No book ${file}` });
    const { lang, suffix, tokens, mode } = req.body || {};
    if (mode !== undefined && !MODES.includes(mode)) return res.status(400).json({ error: `mode must be ${MODES.join(' or ')}` });
    const args = ['src_v4/tools/prep.js', 'init', file];
    if (mode) args.push('--mode', mode);
    const cleanLang = typeof lang === 'string' ? lang.replace(/[\r\n]/g, ' ').trim().slice(0, 60) : '';
    if (cleanLang) args.push('--lang', cleanLang);
    if (suffix !== undefined && suffix !== '') {
        if (!/^[\w-]{1,20}$/.test(String(suffix))) return res.status(400).json({ error: 'suffix must be 1-20 chars: letters, digits, _ or -' });
        args.push('--suffix', String(suffix));
    }
    if (tokens !== undefined && tokens !== '') {
        const n = Number(tokens);
        if (!Number.isInteger(n) || n < 200 || n > 50000) return res.status(400).json({ error: 'tokens must be a whole number from 200 to 50000' });
        args.push('--tokens', String(n));
    }
    jobManager.start(prefix, args, ROOT);
    res.json({ ok: true, args });
});

app.post('/api/projects/:prefix/chat/run', (req, res) => {
    const prefix = validPrefix(req, res);
    if (!prefix) return;
    if (jobManager.isRunning(prefix)) return res.status(409).json({ error: 'Этап уже выполняется для этого проекта' });
    if (!fs.existsSync(statePath(prefix))) return res.status(404).json({ error: 'Project not found' });
    const { tool, command, options } = req.body || {};
    let args;
    try { args = toolArgs(String(tool), String(command), prefix, options); }
    catch (e) { return res.status(400).json({ error: e.message }); }
    jobManager.start(prefix, args, ROOT);
    res.json({ ok: true, args });
});

/**
 * What `batch run` with these options would send next, and how much: the tool's
 * own --dry-run. In a process of its own, as counting a chat's tokens takes
 * seconds and would hold up every page.
 */
app.post('/api/projects/:prefix/chat/preview', (req, res) => {
    const prefix = validPrefix(req, res);
    if (!prefix) return;
    if (jobManager.isRunning(prefix)) return res.status(409).json({ error: 'Этап выполняется' });
    if (!fs.existsSync(statePath(prefix))) return res.status(404).json({ error: 'Project not found' });
    let args;
    try { args = toolArgs('batch', 'run', prefix, req.body?.options); }
    catch (e) { return res.status(400).json({ error: e.message }); }
    execFile(process.execPath, [...args, '--dry-run'], { timeout: 120000, cwd: ROOT, maxBuffer: 1 << 24 }, (error, stdout, stderr) => {
        if (error) return res.status(500).json({ error: String(stderr).trim().split('\n').at(-1) || error.message });
        try { res.json(JSON.parse(String(stdout).trim().split('\n').at(-1))); }
        catch { res.status(500).json({ error: 'The tool gave no count' }); }
    });
});

// --- carrying by hand ---

const DIRS = { prep: 'prep', reference: 'reference', prune: 'prune', batch: 'batch' };

function exchangeDir(prefix, dir) {
    if (!DIRS[dir]) return null;
    return path.join(projectPaths(ROOT, prefix).dir, DIRS[dir]);
}

/** A request to carry: a prompt, a batch turn, a summary request. */
const READABLE = /^(prompt(_\d+)?|turn_\d{3}|summary_prompt_\d+|summary_\d+)\.txt$/;
/** An answer, under the name its tool reads. */
const WRITABLE = {
    prep: /^answer_\d+\.txt$/,
    reference: /^answer_\d+\.txt$/,
    prune: /^answer\.txt$/,
    batch: /^(answer_\d{3}b?|summary_\d+)\.txt$/,
};

app.get('/api/projects/:prefix/chat/file', (req, res) => {
    const prefix = validPrefix(req, res);
    if (!prefix) return;
    const dir = exchangeDir(prefix, String(req.query.dir || ''));
    const name = String(req.query.name || '');
    if (!dir || !READABLE.test(name)) return res.status(400).json({ error: 'No such request' });
    const file = path.join(dir, name);
    if (!fs.existsSync(file)) return res.status(404).json({ error: `${name} is not there` });
    const text = fs.readFileSync(file, 'utf-8');
    if (req.query.download === '1') {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(`${prefix}-${req.query.dir}-${name}`)}"`);
        return res.send(text);
    }
    res.json({ ok: true, name, chars: text.length, text });
});

app.post('/api/projects/:prefix/chat/answer', (req, res) => {
    const prefix = validPrefix(req, res);
    if (!prefix) return;
    if (jobManager.isRunning(prefix)) return res.status(409).json({ error: 'Этап выполняется — приём ответа заблокирован' });
    const { dir: dirName, name, text } = req.body || {};
    const dir = exchangeDir(prefix, String(dirName || ''));
    if (!dir || !WRITABLE[dirName]?.test(String(name || ''))) return res.status(400).json({ error: 'No such answer' });
    if (typeof text !== 'string' || !text.trim()) return res.status(400).json({ error: 'The answer is empty' });
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), text.replace(/\r\n/g, '\n'));
    // The passport may call for a fourth request: where the narrators change.
    const more = dirName === 'prep' && name === 'answer_3.txt' && syncPrepPovPrompt(dir);
    res.json({ ok: true, name, ...(more ? { added: 'prompt_4.txt' } : {}) });
});

// --- agy ---

/**
 * How long agy's quota is kept. Every `agy -p /quota` starts agy, which renews
 * its hour-long sign-in when due; should Google not answer then, agy opens a
 * browser sign-in instead of failing. So it is asked seldom: on opening a card,
 * after a turn agy carried, and on Refresh.
 */
const AGY_QUOTA_TTL = 600000;

let agyVersion = null;   // { at, version } — null version: not installed
let agyCache = null;     // { at, data }
let agyAsking = null;    // the request under way, which a second caller waits on

const runAgy = (args) => new Promise((resolve) => {
    execFile(config.agy?.bin || 'agy', args, { timeout: 60000, cwd: ROOT }, (error, stdout) => resolve(error ? null : String(stdout)));
});

/**
 * agy's version and what is left of its quota. `/quota` costs nothing. The
 * version is asked once while the server runs, a missing agy again with the quota.
 */
async function agyStatus() {
    if (!agyVersion?.version) agyVersion = { at: Date.now(), version: await runAgy(['--version']) };
    if (agyVersion.version === null) return { installed: false };
    const quota = await runAgy(['-p', '/quota']);
    return {
        installed: true,
        version: agyVersion.version.trim(),
        model: config.agy?.model || null,
        // agy gave nothing: Google did not answer, or it wants a sign-in. Not
        // asked again until the cache runs out or Refresh is pressed.
        quotaFailed: quota === null,
        // "Gemini Models<TAB>Weekly Limit Remaining<TAB>16%<TAB>2026-12-08T08:00:48Z"
        quota: (quota || '').split('\n').map(l => l.split('\t')).filter(c => c.length >= 3 && /%$/.test(c[2].trim())).map(c => ({
            group: c[0].trim(), limit: c[1].trim(),
            remaining: Number(c[2].trim().replace('%', '')),
            resetsAt: c[3] && !c[3].startsWith('1970') ? c[3].trim() : null,
        })),
    };
}

app.get('/api/agy', async (req, res) => {
    const fresh = req.query.fresh === '1';
    if (!fresh && agyCache && Date.now() - agyCache.at < AGY_QUOTA_TTL) return res.json(agyCache.data);
    try {
        agyAsking ||= agyStatus().finally(() => { agyAsking = null; });
        const data = await agyAsking;
        agyCache = { at: Date.now(), data };
        res.json(data);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

let modelsCache = null;

/**
 * The models agy offers this account, as `agy models` lists them: an id and a
 * name, "gemini-4-neon-high<TAB>Gemini 4 Neon (High)". Free to ask; kept ten
 * minutes, the list changes with agy's releases, not by the hour.
 */
let modelsAsking = null;

/** `agy models`, read. A failure is kept as long as a list: asking again starts agy again. */
const agyModels = () => new Promise((resolve) => {
    execFile(config.agy?.bin || 'agy', ['models'], { timeout: 60000, cwd: ROOT }, (error, stdout) => {
        if (error) return resolve({ installed: error.code !== 'ENOENT', models: [], error: error.code === 'ENOENT' ? null : error.message });
        const models = String(stdout).split('\n').map(l => l.split('\t')).filter(c => c.length >= 2 && /^[\w.:-]+$/.test(c[0].trim()))
            .map(c => ({ id: c[0].trim(), name: c[1].trim() }));
        resolve({ installed: true, models, default: config.agy?.model || null });
    });
});

app.get('/api/agy/models', async (req, res) => {
    if (req.query.fresh !== '1' && modelsCache && Date.now() - modelsCache.at < AGY_QUOTA_TTL) return res.json(modelsCache.data);
    modelsAsking ||= agyModels().finally(() => { modelsAsking = null; });
    const data = await modelsAsking;
    modelsCache = { at: Date.now(), data };
    res.json(data);
});
