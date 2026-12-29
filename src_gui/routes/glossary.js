/** The glossary editor: the entries with their evidence, review findings, import from another book. */
import fs from 'fs';
import path from 'path';
import { jobManager } from '../jobs.js';
import { createRawClient, PROVIDER_CONFIG_KEY, bookCallBudget } from '../../src_v4/core/llm_client.js';
import { planImport } from '../../src_v4/core/glossary_import.js';
import { glossaryFindings } from '../../src_v4/tools/glossary_hygiene.js';
import { personGroups, MAX_NOTE_CHARS } from '../../src_v4/core/glossary_links.js';
import { getPrompts } from '../../src_v4/prompts.js';
import { findingKey, outstandingFindings as glossaryOutstanding } from '../../src_v4/core/glossary_review.js';
import { applyPassportFinding, passportPrint } from '../../src_v4/core/glossary_passport.js';
import { changeReach, queueChanges } from '../../src_v4/core/glossary_reach.js';
import { loadPassport } from '../../src_v4/core/passport.js';
import { wordDiff } from '../../src_v4/core/text_diff.js';
import { glossaryWords } from '../../src_v4/core/glossary_prune.js';
import { listProjects, projectPaths } from '../../src_v4/core/paths.js';
import { chunkFinder } from '../../src_v4/core/text_stats.js';
import { extractFromTags } from '../../src_v4/utils/parsers.js';
import config from '../../src_v4/config.js';
import { ROOT, app } from '../app.js';
import { isValidPrefix, statePath, glossaryPath, reviewPath, passportPath, readJson, writeJsonAtomic, validPrefix, projectTargetLanguage, formGroups, resolveSourceFile, bookModelInfo, loadEffectiveConfig } from '../helpers.js';

// --- API: glossary ---

// --- API: glossary import from another book of the series ---
//
// Read-only: the editor applies the plan in memory and the person saves it with
// the usual button, so the unsaved-changes guard covers an import like any edit.

/** This book's original text: its chunks, or the source file before it is split. */
function projectSourceText(prefix) {
    try {
        const chunks = readJson(statePath(prefix)).chunks || [];
        if (chunks.length) return chunks.map(c => c.original || '').join('\n');
    } catch { /* fall back to the file */ }
    const file = resolveSourceFile(prefix);
    if (!file) return '';
    try { return fs.readFileSync(path.isAbsolute(file) ? file : path.join(ROOT, file), 'utf-8'); } catch { return ''; }
}

app.get('/api/projects/:prefix/glossary/import-sources', (req, res) => {
    const prefix = validPrefix(req, res);
    if (!prefix) return;
    // Another language's glossary renders the names into that language, which is
    // never what a series wants carried across.
    const lang = projectTargetLanguage(prefix);
    const sources = [];
    for (const other of listProjects(ROOT)) {
        if (other === prefix || !fs.existsSync(glossaryPath(other))) continue;
        if (projectTargetLanguage(other) !== lang) continue;
        let terms = 0;
        try { const g = readJson(glossaryPath(other)); terms = Array.isArray(g) ? g.length : 0; } catch { continue; }
        if (terms) sources.push({ prefix: other, terms });
    }
    res.json({ language: lang, sources });
});

app.get('/api/projects/:prefix/glossary/import-preview', (req, res) => {
    const prefix = validPrefix(req, res);
    if (!prefix) return;
    const from = String(req.query.from || '');
    if (!isValidPrefix(from) || from === prefix || !fs.existsSync(glossaryPath(from))) {
        return res.status(400).json({ error: 'Unknown source project' });
    }
    let incoming, current = [];
    try { incoming = readJson(glossaryPath(from)); } catch (e) { return res.status(500).json({ error: e.message }); }
    if (fs.existsSync(glossaryPath(prefix))) {
        try { current = readJson(glossaryPath(prefix)); } catch (e) { return res.status(500).json({ error: e.message }); }
    }
    const text = projectSourceText(prefix);
    if (!text.trim()) return res.status(409).json({ error: 'This book has no text to match the glossary against yet' });
    res.json({ from, ...planImport(current, incoming, text) });
});

app.get('/api/projects/:prefix/glossary', async (req, res) => {
    const prefix = validPrefix(req, res);
    if (!prefix) return;
    const gp = glossaryPath(prefix);
    if (!fs.existsSync(gp)) return res.json({ terms: [], counts: [] });

    const terms = readJson(gp);

    // The model's review, if one has been run. It is a separate file because
    // nothing in it is applied automatically — the editor shows each finding on
    // the row it concerns and the human decides.
    let review = null;
    if (fs.existsSync(reviewPath(prefix))) {
        try { review = readJson(reviewPath(prefix)); } catch { review = null; }
    }

    // How many chunks mention each term — helps spotting junk entries
    let counts = [];
    // Hygiene findings per row, from the same code the CLI report uses: entries
    // absent from the text, case duplicates, names nested inside other names,
    // contradictory genders. Editing these is a human's job — the point of
    // showing them here is that the console report cannot be edited from.
    let findings = [];
    // What one whole-book call would cost, so the editor can say so before
    // spending it. The book half is free — the splitter already counted every
    // chunk; the glossary half is estimated from its size rather than tokenised,
    // which would cost more than the answer is worth on every page load.
    let bookTokens = 0;
    // The source itself, needed twice below and so read once here rather than
    // hidden inside the branch that first wanted it.
    let source = '';
    if (fs.existsSync(statePath(prefix))) {
        const chunks = readJson(statePath(prefix)).chunks || [];
        bookTokens = chunks.reduce((n, c) => n + (c.tokens || Math.round((c.original || '').length / 4)), 0);
        // Counted the way the cheat sheet finds an entry (entryRegex): whole
        // words, a name with its case, any whitespace between the words of a
        // term. That last part matters because books arrive hard-wrapped —
        // "Modelview Matrix" is "Modelview\nMatrix" in Sterling's Junk DNA, and
        // a plain substring test called eight of that book's entries absent,
        // which is what the junk filter then offers to delete. The count used to
        // be a lower-cased substring, so it also credited "Face" with every
        // "face" — the very chunks the cheat sheet no longer sends it to.
        //
        // Run as it was, the regex over every chunk for every entry took three
        // seconds on Crystal Society (654 entries, 200 chunks) against one for
        // the substring test it replaced. Anything the regex finds contains the
        // entry's longest word in some case, so a lower-cased substring test on
        // that word rules most chunks out first and cannot rule a match out.
        //
        // Even so, 2269 entries over a 1.3 MB book took eleven seconds,
        // counted here and again by the hygiene below. Now the book is indexed
        // once, each entry is looked for only around its rarest word
        // (chunkFinder), and the hygiene is handed these counts.
        source = chunks.map(c => c.original || '').join('\n');
        const foundIn = chunkFinder(chunks.map(c => c.original || ''));
        counts = terms.map(term => foundIn(term).size);
        try {
            findings = glossaryFindings(terms, source, counts);
        } catch (e) {
            // A glossary must stay editable even if the analysis chokes on it.
            console.warn(`[GUI] Glossary analysis failed for ${prefix}: ${e.message}`);
        }
    }

    // Model findings ride in the same per-row array the editor already renders,
    // so one marker and one filter cover both sources.
    let reviewMeta = null;
    const passport = loadPassport(passportPath(prefix));
    if (review) {
        // Resolved against the glossary as it stands, not as it stood: a finding
        // that has been acted on drops out by itself, so editing one entry never
        // costs the review of the others.
        const { byRow, additions, passport: parts, decided, count: outstanding } = glossaryOutstanding(review, terms, source, passport);
        if (findings.length === terms.length) byRow.forEach((list, i) => findings[i].push(...list));

        // Built field by field on purpose. The review file also holds the
        // findings that failed verification, and spreading the object would put
        // them one careless render away from looking like the rest.
        reviewMeta = {
            generatedAt: review.generatedAt,
            model: review.model,
            round: review.round ?? null,
            score: review.score ?? null,
            summary: review.summary || null,
            // The same file holds the glossary review, the check against an
            // earlier book's translation and the pruning: each writes the
            // findings the editor shows, and without this they all read alike.
            source: ['reference', 'prune'].includes(review.source) ? review.source : 'review',
            reference: review.reference ? path.basename(review.reference) : null,
            total: (review.findings || []).length + (review.transferred || []).length,
            outstanding,
            // Closed by a person, to be read and taken back.
            decided,
            // Proposals that belong to no row: terms the book uses and the
            // glossary lacks. They have nowhere to be marked, so they travel
            // separately and the editor lists them on their own.
            additions,
            // Corrections to the passport, where it and the glossary disagree:
            // shown whole, with what changes marked.
            passport: parts.map(f => ({
                key: f.key, part: f.part, entry: f.entry, problem: f.problem, quote: f.quote,
                gender: f.fix.gender || null, runs: f.fix.text ? wordDiff(f.was, f.fix.text) : [],
            })),
        };
    }

    // Entries the preparation took from an earlier book's translation but whose
    // quote it could not find there (prep/report.json). The report asks for a
    // check by hand, and the check is made here, so the editor offers them as a
    // filter. Sent as the originals the report names, lower-cased, not as row
    // numbers: the editor deletes and adds rows before it saves, and decides
    // there whether an entry has had its check (marked checked).
    let unconfirmed = [];
    try {
        const report = readJson(path.join(projectPaths(ROOT, prefix).dir, 'prep', 'report.json'));
        unconfirmed = [...new Set((report.unconfirmed || []).map(s => String(s).trim().toLowerCase()).filter(Boolean))];
    } catch { /* no preparation, or a report from before it listed these */ }

    // 2.7 characters per token, not the 4 that prose gives: the block is JSON
    // with two scripts in it, and punctuation and Cyrillic both tokenise badly.
    // Calibrated against the real tokenizer on this glossary — 28 615 estimated
    // against 28 531 counted. It has to err high rather than low, or the editor
    // offers a call the stage will refuse.
    const glossaryTokens = Math.round(terms.reduce((n, t) =>
        n + String(t.original || '').length + String(t.translation || '').length + String(t.notes || '').length + 40, passportPrint(passport).length) / 2.7);

    res.json({
        terms, counts, findings,
        // Entries are forms; how many words they are is what the clean-up goes by.
        words: glossaryWords(terms).length,
        // Entries that are inflections of one source word and are translated two
        // ways. Sent per row rather than as a list of groups: the editor shows
        // rows, and a group number on each member is what lets it gather them
        // and put the widest disagreement first. The warning before the translation
        // promised this list opens here, and for a while it did not.
        forms: formGroups(terms),
        // Forms of one name gathered around a prime, for the editor's people
        // view — see core/glossary_links.js. Indices into `terms`, like forms.
        people: personGroups(terms),
        noteLimit: MAX_NOTE_CHARS,
        review: reviewMeta,
        unconfirmed,
        // The editor offers to run the review itself, and both of these decide
        // whether it may: a stage already running, or an estimate that will not
        // fit one call.
        running: jobManager.isRunning(prefix),
        estimate: { bookTokens, glossaryTokens, budget: bookCallBudget() },
        bookModel: await bookModelInfo(),
    });
});

// Decide a finding: dismiss it (wrong), mark it done (dealt with by hand), or
// take either back; `restoreAll` takes back every one. Accepting a finding on
// an entry is not here: it changes the glossary, and the editor writes that. One
// on the passport is ("accept"): the editor does not hold the passport, so the
// correction goes from the review into the file as the file is now.
//
// A finding outlives a save, which is the point — but it means one a person
// has judged wrong would return on every load forever. The decision is recorded
// against what the finding says (see findingKey), not where it sat, so it also
// survives the review being run again.
app.post('/api/projects/:prefix/glossary-review/decide', (req, res) => {
    const prefix = validPrefix(req, res);
    if (!prefix) return;
    if (jobManager.isRunning(prefix)) {
        return res.status(409).json({ error: 'Этап выполняется — решения заблокированы' });
    }
    const rp = reviewPath(prefix);
    if (!fs.existsSync(rp)) return res.status(404).json({ error: 'No glossary review for this project' });

    const { key, action } = req.body || {};
    if (!['accept', 'dismiss', 'handled', 'restore', 'restoreAll'].includes(action)) {
        return res.status(400).json({ error: 'action must be accept, dismiss, handled, restore or restoreAll' });
    }
    const k = typeof key === 'string' ? key.trim().toLowerCase() : '';
    if (action !== 'restoreAll' && !k) return res.status(400).json({ error: 'key is required' });
    let review;
    try { review = readJson(rp); }
    catch (e) { return res.status(500).json({ error: `Could not read the review: ${e.message}` }); }

    if (action === 'accept') {
        const finding = (review.findings || []).find(f => f.action === 'passport' && findingKey(f) === k);
        if (!finding) return res.status(404).json({ error: 'No such finding about the passport' });
        let passport;
        try { passport = readJson(passportPath(prefix)); }
        catch (e) { return res.status(409).json({ error: `Could not read the passport: ${e.message}` }); }
        if (!applyPassportFinding(passport, finding)) {
            return res.status(409).json({ error: 'The passport has changed since this finding was made' });
        }
        writeJsonAtomic(passportPath(prefix), { ...passport, updatedAt: new Date().toISOString() });
        return res.json({ ok: true });
    }

    // A key is in one of the lists or in neither.
    const without = (list) => (action === 'restoreAll' ? [] : (list || []).map(x => String(x).toLowerCase()).filter(x => x !== k));
    review.dismissed = without(review.dismissed);
    review.handled = without(review.handled);
    if (action === 'dismiss') review.dismissed.push(k);
    if (action === 'handled') review.handled.push(k);
    writeJsonAtomic(rp, review);
    res.json({ ok: true });
});

app.put('/api/projects/:prefix/glossary', (req, res) => {
    const prefix = validPrefix(req, res);
    if (!prefix) return;
    if (jobManager.isRunning(prefix)) {
        return res.status(409).json({ error: 'Этап выполняется — редактирование заблокировано' });
    }
    const terms = req.body;
    if (!Array.isArray(terms)) return res.status(400).json({ error: 'Expected an array of terms' });
    writeJsonAtomic(glossaryPath(prefix), terms);
    res.json({ ok: true, count: terms.length });
});

// What the glossary's changes since `before` leave behind in chunks already
// translated (core/glossary_reach.js). `before` is what the editor's page held
// when it was opened, so changes add up over several saves, and one taken back
// is no change. With `picks` the chosen ones are queued for Fixes.
app.post('/api/projects/:prefix/glossary-reach', (req, res) => {
    const prefix = validPrefix(req, res);
    if (!prefix) return;
    const { before, picks } = req.body || {};
    if (!Array.isArray(before) || (picks !== undefined && !Array.isArray(picks))) {
        return res.status(400).json({ error: 'Expected { before: [entries], picks?: [{ id, all }] }' });
    }
    if (picks && jobManager.isRunning(prefix)) {
        return res.status(409).json({ error: 'Этап выполняется — очередь заблокирована' });
    }
    if (!fs.existsSync(statePath(prefix)) || !fs.existsSync(glossaryPath(prefix))) return res.json({ changes: [] });
    let state, glossary;
    try {
        state = readJson(statePath(prefix));
        glossary = readJson(glossaryPath(prefix));
    } catch (e) { return res.status(500).json({ error: e.message }); }

    const reach = changeReach(before, glossary, state.chunks || []);
    if (!picks) {
        return res.json({ changes: reach.map(({ id, field, entries, from, to, chunks, missing }) => ({
            id, field, from, to, names: entries.map(e => String(e.original).trim()),
            chunks: chunks.length, missing: missing ? missing.length : null,
        })) });
    }
    const queued = queueChanges(state.chunks, reach, picks, getPrompts(config.translation.promptLang).glossaryChange);
    if (queued.length) {
        state.metadata = { ...state.metadata, updatedAt: new Date().toISOString() };
        writeJsonAtomic(statePath(prefix), state);
    }
    res.json({ ok: true, queued: queued.length });
});

// One note for the forms of one name, written by the regular model from the
// notes the forms already have. Only the names and notes are sent, never the
// book: the notes are what is being condensed, and a call this size should cost
// nothing worth mentioning. The answer only fills the editor's field — the
// person reads it and decides.
app.post('/api/projects/:prefix/glossary/merge-note', async (req, res) => {
    const prefix = validPrefix(req, res);
    if (!prefix) return;
    const entries = (Array.isArray(req.body?.entries) ? req.body.entries : [])
        .slice(0, 30)
        .map(e => ({
            original: String(e?.original || '').slice(0, 120),
            translation: String(e?.translation || '').slice(0, 120),
            notes: String(e?.notes || '').slice(0, 1000),
        }))
        .filter(e => e.notes.trim());
    if (!entries.length) return res.status(400).json({ error: 'No notes to combine' });

    let cfg;
    try { cfg = await loadEffectiveConfig(); } catch (e) { return res.status(500).json({ error: e.message }); }
    const provider = cfg.activeProvider;
    const conf = cfg[PROVIDER_CONFIG_KEY[provider]];
    if (!conf) return res.status(400).json({ error: `Invalid provider: ${provider}` });

    let targetLang = cfg.translation?.targetLanguage;
    try { targetLang = readJson(statePath(prefix)).metadata?.targetLanguage || targetLang; } catch { /* no state yet */ }
    const prompts = getPrompts(cfg.translation?.promptLang);

    try {
        const client = createRawClient(provider, conf);
        const result = await Promise.race([
            client.invoke([
                { role: 'system', content: prompts.glossaryNote.system(targetLang, MAX_NOTE_CHARS) },
                { role: 'user', content: prompts.glossaryNote.user(entries) },
            ]),
            new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 180000)),
        ]);
        const content = result?.content;
        const text = typeof content === 'string' ? content
            : Array.isArray(content) ? content.map(p => p?.text || '').join('') : '';
        const note = (extractFromTags(text, 'note') ?? text).replace(/\s+/g, ' ').trim();
        if (!note) return res.status(502).json({ error: 'The model returned an empty note' });
        res.json({ note, model: conf.modelName });
    } catch (e) {
        res.status(502).json({ error: e.message || String(e) });
    }
});
