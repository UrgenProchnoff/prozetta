/**
 * Cut a book's chunks again, at the chunk size the settings now hold.
 *
 *   node src_v4/tools/rechunk.js <project> [--tokens N] [--dry-run]
 *
 * A project is cut once, when it is created, and keeps that size: changing the
 * chunk size in the settings afterwards changes nothing about it. One book was
 * created at 500+500 tokens and the size raised to 1000+1000 an hour later,
 * leaving 415 chunks of ~3000 characters where the new size gives about half as
 * many. --tokens N cuts at about N tokens a chunk; without it, at the size the
 * settings hold now. The size used is recorded in the project.
 *
 * Only before anything is translated: a translation belongs to its chunk.
 * What the chunks already carry goes across:
 *   - extracted terms, by locating their text (core/rechunk.js);
 *   - the passport's point-of-view map — each span's edges become hard breaks,
 *     so no new chunk joins two narrators, and the span is renumbered.
 * The glossary holds no chunk numbers and stays as it is. state.json and
 * passport.json are copied to *.before-rechunk.json first.
 */
import fs from 'fs';
import { ProjectState } from '../core/state_manager.js';
import { projectPaths } from '../core/paths.js';
import { splitTextIntoChunks, chunkSizeOf, chunkSizeFor } from '../core/tokenizer.js';
import { carryExtraction } from '../core/rechunk.js';
import { loadPassport, savePassport, isEmptyPassport } from '../core/passport.js';

const ROOT = process.cwd();
const [, , prefix, ...rest] = process.argv;
const dryRun = rest.includes('--dry-run');
const tokensAt = rest.indexOf('--tokens');
const tokens = tokensAt === -1 ? null : Number(rest[tokensAt + 1]);
const die = (message) => { console.error(message); process.exit(1); };
if (!prefix) die('Usage: node src_v4/tools/rechunk.js <project> [--tokens N] [--dry-run]');
if (tokensAt !== -1 && !(tokens >= 200)) die('--tokens takes a number of tokens a chunk, 200 or more.');

const paths = projectPaths(ROOT, prefix);
if (!fs.existsSync(paths.state)) die(`No project "${prefix}" (looked for ${paths.state}).`);
// Headings are matched to chunk numbers there; none is made before a translation.
if (fs.existsSync(paths.structure)) die('The project has a book structure (structure.json), which counts in chunks. Not re-cutting.');

const state = new ProjectState(ROOT, prefix);
state.load();
const old = state.getChunks();
const translated = old.filter(c => c.translation || c.history?.length).length;
if (translated) die(`${translated} chunk(s) already have a translation, which belongs to its chunk. Not re-cutting.`);

// Old and new chunks are consecutive slices of one string: a chunk is a range
// of character offsets, and that is what carries the map across.
const starts = [];
let at = 0;
for (const c of old) { starts.push(at); at += c.original.length; }
starts.push(at);

const passport = loadPassport(paths.passport);
const spans = isEmptyPassport(passport) ? [] : (passport.povMap || []);
const breaks = [...new Set(spans.flatMap(s => [starts[s.fromChunk], starts[s.toChunk + 1]]))]
    .filter(o => o > 0 && o < at);

const source = old.map(c => c.original).join('');
const sizeNow = tokens ? chunkSizeFor(tokens) : chunkSizeOf();
const cut = splitTextIntoChunks(source, breaks, sizeNow);
const { chunks, stats, refused } = carryExtraction(old, cut);
if (refused) die(`Not re-cutting: ${refused}.`);

const newStarts = [];
let pos = 0;
for (const c of chunks) { newStarts.push(pos); pos += c.original.length; }
const chunkAt = (offset) => {
    let i = newStarts.length - 1;
    while (i > 0 && newStarts[i] > offset) i--;
    return i;
};
const map = spans.map(s => ({ ...s, fromChunk: chunkAt(starts[s.fromChunk]), toChunk: chunkAt(starts[s.toChunk + 1] - 1) }));
const straddling = map.filter(s => newStarts[s.fromChunk] !== starts[spans[map.indexOf(s)].fromChunk]).length;

const size = (list) => list.map(c => c.original.length).sort((a, b) => a - b)[list.length >> 1];
console.log(`Chunk size now ${sizeNow.base}+${sizeNow.overflow} tokens.`);
console.log(`${old.length} chunks (median ${size(old)} characters) → ${chunks.length} (median ${size(chunks)}).`);
if (spans.length) console.log(`Point-of-view map: ${spans.length} span(s) renumbered, ${breaks.length} break(s) kept${straddling ? `, ${straddling} not on a chunk edge` : ''}.`);
console.log(`Extracted terms: ${stats.terms} carried — ${stats.located} by their text${stats.fallback ? `, ${stats.fallback} by overlap` : ''}; `
    + `${stats.extracted}/${chunks.length} chunk(s) marked as extracted.`);
if (stats.extracted < chunks.length) {
    console.log('The rest will be picked up by the next extraction run.');
}
if (dryRun) {
    console.log('Dry run: nothing written.');
    process.exit(0);
}

fs.copyFileSync(paths.state, paths.state.replace(/\.json$/, '.before-rechunk.json'));
state.setChunks(chunks);
state.data.metadata.chunkSize = sizeNow;
state.save();
if (spans.length) {
    fs.copyFileSync(paths.passport, paths.passport.replace(/\.json$/, '.before-rechunk.json'));
    passport.povMap = map;
    savePassport(paths.passport, passport);
}
console.log('Written; the old files are kept as *.before-rechunk.json.');
