/** The book passport: reading it and saving hand corrections. */
import fs from 'fs';
import { jobManager } from '../jobs.js';
import { acceptedNotes, loadPassport, povMapNeeded, seriesNotes } from '../../src_v4/core/passport.js';
import { listProjects } from '../../src_v4/core/paths.js';
import { countTokens } from '../../src_v4/core/tokenizer.js';
import { bookText, placeQuote, findBoundaries } from '../../src_v4/core/note_bounds.js';
import { ROOT, app } from '../app.js';
import { statePath, passportPath, readJson, writeJsonAtomic, isValidPrefix, validPrefix, projectTargetLanguage, speechAdherence } from '../helpers.js';

// --- API: passport ---
// The book passport holds decisions that hold for the whole book — narration
// person and tense, the form of address, the point-of-view cast with their
// dossiers, and which chunks belong to whom. It is built by --stage=passport
// and, like the glossary, is meant to be reviewed by a human.

app.get('/api/projects/:prefix/passport', (req, res) => {
    const prefix = validPrefix(req, res);
    if (!prefix) return;
    const pp = passportPath(prefix);
    if (!fs.existsSync(pp)) return res.json({ exists: false, passport: null });
    try {
        const passport = readJson(pp);
        // As loadPassport reads it: a map counted from names is no map.
        if (passport.source?.povMapFrom === 'anchors') { passport.povMap = []; delete passport.source.povMapFrom; }
        // Chunk count lets the map be drawn to scale even where spans are sparse.
        let total = 0;
        let chunks = [];
        if (fs.existsSync(statePath(prefix))) {
            chunks = readJson(statePath(prefix)).chunks || [];
            total = chunks.length;
        }
        // The dialogue field is a norm; whether the text obeys it is a separate
        // fact, and the page that invites you to change the norm is where you
        // want to see what changing it would be arguing with.
        // Accepted notes ride along on every chunk, so their cost is per chunk.
        const notes = acceptedNotes(passport);
        const notesTokens = notes.length
            ? countTokens(notes.map(n => `- ${n.topic ? `${n.topic}: ` : ''}${n.advice}`).join('\n')) : 0;
        const translated = chunks.filter(c => c.translation).length;
        res.json({ exists: true, passport, totalChunks: total, translated, povMapNeeded: povMapNeeded(passport), notesTokens,
            bounds: noteBounds(passport, chunks), speech: speechAdherence(chunks, passport?.dialogue?.marker || null) });
    } catch (e) {
        res.status(500).json({ error: `Не удалось прочитать паспорт: ${e.message}` });
    }
});

// Where each note boundary falls, by its quote: the page shows the chunk and
// warns about a quote the text does not hold. Keyed by the quote rather than by
// the note, so it stays right while notes are added and removed unsaved.
function noteBounds(passport, chunks) {
    const quotes = new Set();
    for (const n of passport?.notes || []) for (const q of [n?.from, n?.until]) if (q) quotes.add(String(q).trim());
    if (!quotes.size) return {};
    const book = bookText(chunks);
    const out = {};
    for (const q of quotes) {
        const at = placeQuote(book, q);
        out[q] = at.found ? { found: true, chunk: at.chunk, cut: at.cut } : { found: false, ambiguous: at.ambiguous };
    }
    return out;
}

// A place in the book to bound a note by, found by what a person remembers of
// it — in the original or in the translation.
app.get('/api/projects/:prefix/passport/find', (req, res) => {
    const prefix = validPrefix(req, res);
    if (!prefix) return;
    let chunks;
    try { chunks = readJson(statePath(prefix)).chunks || []; } catch { return res.status(404).json({ error: 'Project not found' }); }
    const hits = findBoundaries(chunks, req.query.q);
    const book = hits.length ? bookText(chunks) : null;
    res.json({ hits: hits.map(h => ({ ...h, cut: placeQuote(book, h.quote).cut })) });
});

app.put('/api/projects/:prefix/passport', (req, res) => {
    const prefix = validPrefix(req, res);
    if (!prefix) return;
    if (jobManager.isRunning(prefix)) {
        return res.status(409).json({ error: 'Этап выполняется — редактирование заблокировано' });
    }
    const passport = req.body;
    if (!passport || typeof passport !== 'object' || Array.isArray(passport)) {
        return res.status(400).json({ error: 'Expected a passport object' });
    }
    writeJsonAtomic(passportPath(prefix), { ...passport, updatedAt: new Date().toISOString() });
    res.json({ ok: true });
});

// --- Notes from another book of the series ---

// The books that have an accepted note this one lacks.
app.get('/api/projects/:prefix/passport/note-sources', (req, res) => {
    const prefix = validPrefix(req, res);
    if (!prefix) return;
    const passport = loadPassport(passportPath(prefix));
    const language = projectTargetLanguage(prefix);
    const author = passport.author?.name;
    const sources = [];
    for (const other of listProjects(ROOT)) {
        if (other === prefix || !fs.existsSync(passportPath(other))) continue;
        const theirs = loadPassport(passportPath(other));
        const { add, known, bounded } = seriesNotes(passport, theirs, other);
        // The language is in the state, a file of many megabytes: read last.
        if (add.length && projectTargetLanguage(other) === language) {
            sources.push({ prefix: other, add: add.length, known, bounded, sameAuthor: Boolean(author) && theirs.author?.name === author });
        }
    }
    // A series has one author: those books first.
    sources.sort((a, b) => b.sameAuthor - a.sameAuthor);
    res.json({ language, sources });
});

// Bring them in, as proposals. Written at once, like a decision on a note.
app.post('/api/projects/:prefix/passport/bring-notes', (req, res) => {
    const prefix = validPrefix(req, res);
    if (!prefix) return;
    if (jobManager.isRunning(prefix)) {
        return res.status(409).json({ error: 'Этап выполняется — редактирование заблокировано' });
    }
    const from = String(req.body?.from || '');
    if (!isValidPrefix(from) || from === prefix || !fs.existsSync(passportPath(from))) {
        return res.status(400).json({ error: 'Unknown source project' });
    }
    let passport;
    try { passport = readJson(passportPath(prefix)); } catch { return res.status(404).json({ error: 'No passport for this project' }); }
    const { add } = seriesNotes(passport, loadPassport(passportPath(from)), from);
    writeJsonAtomic(passportPath(prefix), { ...passport, notes: [...(passport.notes || []), ...add], updatedAt: new Date().toISOString() });
    res.json({ ok: true, added: add.length });
});

// Decide one note: accepted, rejected, or back among the proposed. Written at
// once and on its own, so a decision neither waits for the page's Save nor
// carries the rest of the form with it. The note is named by its place and its
// text: the place alone could mean another note by now.
app.post('/api/projects/:prefix/passport/note', (req, res) => {
    const prefix = validPrefix(req, res);
    if (!prefix) return;
    if (jobManager.isRunning(prefix)) {
        return res.status(409).json({ error: 'Этап выполняется — редактирование заблокировано' });
    }
    const { index, advice, status } = req.body || {};
    if (!['accepted', 'rejected', 'proposed'].includes(status)) return res.status(400).json({ error: 'status must be accepted, rejected or proposed' });
    let passport;
    try { passport = readJson(passportPath(prefix)); } catch { return res.status(404).json({ error: 'No passport for this project' }); }
    const note = passport.notes?.[index];
    if (!note || note.advice !== advice) return res.status(409).json({ error: 'The passport has changed since this page was opened — reload it' });
    note.status = status;
    writeJsonAtomic(passportPath(prefix), { ...passport, updatedAt: new Date().toISOString() });
    res.json({ ok: true });
});
