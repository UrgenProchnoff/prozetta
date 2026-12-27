/**
 * Bring a book's glossary in line with the published translation of the
 * series' earlier book.
 *
 *   node src_v4/tools/reference.js build <project> <reference.txt> [--parts N] [--book] [--separate]
 *       Write the request into projects/<project>/reference/prompt_1.txt … _N.txt:
 *       the first carries the instructions, the earlier book's translation and
 *       the first part of the glossary; each next one only the next part, to be
 *       pasted into the same chat. With --book the first also carries this
 *       book's original, for what each entry denotes and how it is used — more
 *       than a glossary note can say, at the price of twice the size. With
 *       --separate every file is whole — instructions, texts and its part —
 *       for a new chat each. A model with a 1M window takes the book and
 *       the glossary whole; the answer, a list of edits, is what would not fit
 *       in one go, so the glossary is sent in parts (about 400 entries each).
 *
 *   node src_v4/tools/reference.js run <project> [--via cli|api] [--agent agy|claude] [--provider NAME] [--model NAME] [--effort LEVEL]
 *       Send the prompts instead of carrying them by hand: through a CLI agent, agy or claude,
 *       or with --via api to the large model's provider (core/chat_send.js):
 *       one conversation for all the parts, or one each when built --separate.
 *       Each answer is saved as its turn ends; run again after a failure, it
 *       asks only for those still missing.
 *
 *   node src_v4/tools/reference.js apply <project> [--model NAME] [--replace]
 *       Read reference/answer_*.txt — one per part, in name order — check every
 *       edit and record the ones that pass as the glossary review, for the
 *       glossary editor: nothing changes in the glossary until a person accepts.
 *
 * The check is the glossary review's own (core/glossary_review.js), with one
 * difference: an edit's quote is looked for in the earlier book, which is what
 * it quotes. An edit whose quote is not there is dropped — a model answering
 * from memory of a published book is exactly what the quote is there to catch.
 * Only translation and gender are taken from it, and a translation that
 * differs only in quotation marks is no difference (core/glossary_reference.js).
 */
import fs from 'fs';
import path from 'path';
import { ProjectState } from '../core/state_manager.js';
import { projectPaths } from '../core/paths.js';
import { countTokens, stripInvisibleRuns } from '../core/tokenizer.js';
import { fingerprint } from '../core/book_call.js';
import { applyGlossaryReview } from '../stages/04_glossary_review.js';
import { outstandingFindings } from '../core/glossary_review.js';
import { loadPassport } from '../core/passport.js';
import { bindingEdit } from '../core/glossary_reference.js';
import { sendPromptFiles, sendOptions, saveChatUsage } from '../core/chat_send.js';
import { extractJson } from '../utils/parsers.js';
import { writeFileAtomic } from '../utils/atomic_write.js';
import config from '../config.js';
import { getPrompts } from '../prompts.js';

const ROOT = process.cwd();
const [, , command, prefix, ...rest] = process.argv;
const die = (message) => { console.error(message); process.exit(1); };
function option(name) {
    const at = rest.indexOf(`--${name}`);
    if (at === -1) return undefined;
    const value = rest[at + 1];
    rest.splice(at, 2);
    return value;
}
function flag(name) {
    const at = rest.indexOf(`--${name}`);
    if (at === -1) return false;
    rest.splice(at, 1);
    return true;
}

if (!['build', 'run', 'apply'].includes(command) || !prefix) {
    die('Usage: node src_v4/tools/reference.js build <project> <reference.txt> [--parts N] [--book] [--separate]\n' +
        '       node src_v4/tools/reference.js run <project> [--via cli|api] [--agent agy|claude] [--provider NAME] [--model NAME] [--effort LEVEL]\n' +
        '       node src_v4/tools/reference.js apply <project> [--model NAME] [--replace]');
}
const paths = projectPaths(ROOT, prefix);
if (!fs.existsSync(paths.state)) die(`No project "${prefix}" (looked for ${paths.state}).`);
if (!fs.existsSync(paths.glossary)) die('The project has no glossary yet: run the extraction first.');
const dir = path.join(paths.dir, 'reference');
const buildFile = path.join(dir, 'build.json');
const chatFile = path.join(dir, 'chat.json');
const glossary = JSON.parse(fs.readFileSync(paths.glossary, 'utf-8'));
const readReference = (file) => stripInvisibleRuns(fs.readFileSync(file, 'utf-8'));

if (command === 'build') {
    const parts = Number(option('parts')) || Math.max(1, Math.ceil(glossary.length / 400));
    const withBook = flag('book');
    // Every part whole, for a chat of its own: no answer has to share a chat
    // with the ones before it.
    const separate = flag('separate');
    const file = rest[0];
    if (!file || !fs.existsSync(file)) die(`No reference file${file ? ` "${file}"` : ''}: give the earlier book's translation as a .txt.`);
    const reference = readReference(file);
    const prompts = getPrompts(config.translation.promptLang).glossaryReference;
    const state = new ProjectState(ROOT, prefix);
    state.load();
    const targetLang = state.data.metadata?.targetLanguage || config.translation.targetLanguage;

    const rows = glossary.map(t => ({
        original: t.original,
        translation: t.translation,
        type: t.type || undefined,
        gender: t.gender || undefined,
        notes: String(t.notes || '').slice(0, 200) || undefined,
    }));
    const per = Math.ceil(rows.length / parts);
    const slices = Array.from({ length: parts }, (_, k) => rows.slice(k * per, (k + 1) * per)).filter(s => s.length);

    fs.mkdirSync(dir, { recursive: true });
    for (const f of fs.readdirSync(dir)) if (/^prompt_\d+\.txt$/.test(f)) fs.unlinkSync(path.join(dir, f));
    const head = [prompts.system(targetLang, withBook), withBook && prompts.book(state.getChunks().map(c => c.original).join('')),
        prompts.reference(reference)].filter(Boolean).join('\n\n');
    const written = slices.map((slice, k) => {
        const text = k === 0 || separate
            ? `${head}\n\n${prompts.part(k + 1, slices.length, slice)}`
            : prompts.next(k + 1, slices.length, slice);
        const out = path.join(dir, `prompt_${k + 1}.txt`);
        fs.writeFileSync(out, text);
        return { out, tokens: countTokens(text), entries: slice.length };
    });
    writeFileAtomic(buildFile, JSON.stringify({
        reference: path.relative(ROOT, path.resolve(file)),
        referenceFingerprint: fingerprint(reference),
        glossaryFingerprint: fingerprint(JSON.stringify(glossary)),
        parts: slices.length,
        withBook,
        separate,
        createdAt: new Date().toISOString(),
    }, null, 2));

    console.log(`Glossary: ${glossary.length} entries in ${slices.length} part(s). Reference: ${path.basename(file)}.`);
    for (const w of written) console.log(`  ${w.out} — ${w.entries} entries, ~${Math.round(w.tokens / 1000)}k tokens`);
    console.log(separate
        ? 'Each is whole: give each to a NEW chat of a model with a 1M window, and save each answer as'
        : 'Paste them one after another into ONE chat of a model with a 1M window, and save each answer as');
    console.log(`${path.join(dir, 'answer_1.txt')}, answer_2.txt … — or send them (add --agent claude for claude instead of agy, --via api for the API): node src_v4/tools/reference.js run ${prefix}.`);
    console.log(`Then: node src_v4/tools/reference.js apply ${prefix}`);
}

if (command === 'run') {
    if (!fs.existsSync(buildFile)) die(`Nothing built: run "build" first (${buildFile}).`);
    const build = JSON.parse(fs.readFileSync(buildFile, 'utf-8'));
    const items = Array.from({ length: build.parts }, (_, k) => ({
        prompt: path.join(dir, `prompt_${k + 1}.txt`), answer: path.join(dir, `answer_${k + 1}.txt`),
    }));
    try {
        await sendPromptFiles(items, {
            chatFile, builtAt: build.createdAt, separate: build.separate,
            ...sendOptions(option), stage: 'chat_reference', log: (line) => console.log(line),
        });
    } catch (e) {
        saveChatUsage(ROOT, prefix);
        die(e.message);
    }
    saveChatUsage(ROOT, prefix);
    console.log(`All answers are in. Next: node src_v4/tools/reference.js apply ${prefix}`);
}

if (command === 'apply') {
    if (!fs.existsSync(buildFile)) die(`Nothing built: run "build" first (${buildFile}).`);
    const build = JSON.parse(fs.readFileSync(buildFile, 'utf-8'));
    const replace = flag('replace');
    // Named on the command line, or the one the answers came from, if they were sent.
    const model = option('model') || (fs.existsSync(chatFile) ? JSON.parse(fs.readFileSync(chatFile, 'utf-8')).model : undefined);
    const reference = readReference(path.resolve(ROOT, build.reference));
    if (fingerprint(reference) !== build.referenceFingerprint) die(`${build.reference} changed after the request was built: build it again.`);

    // Only what is still undecided: a finding acted on drops out by itself, and
    // the file keeps it all the same.
    if (fs.existsSync(paths.review) && !replace) {
        const source = new ProjectState(ROOT, prefix);
        source.load();
        const open = outstandingFindings(JSON.parse(fs.readFileSync(paths.review, 'utf-8')), glossary,
            source.getChunks().map(c => c.original).join('\n'), loadPassport(paths.passport));
        const left = open.count;
        if (left) die(`The glossary review still has ${left} finding(s) not decided; this would replace it. Decide them first, or pass --replace.`);
    }

    const files = fs.readdirSync(dir).filter(f => /^answer_\d+.*\.txt$/.test(f)).sort();
    if (!files.length) die(`No answers: save them as ${path.join(dir, 'answer_1.txt')} and so on.`);
    const findings = [];
    const summaries = [];
    for (const f of files) {
        const text = fs.readFileSync(path.join(dir, f), 'utf-8');
        let raw;
        try {
            raw = extractJson(text);
        } catch (e) {
            die(`${f}: no JSON could be read (${e.message}). Was the answer cut off?`);
        }
        const list = Array.isArray(raw) ? raw : (raw?.findings || []);
        findings.push(...list);
        if (raw?.summary) summaries.push(String(raw.summary).trim());
        console.log(`${f}: ${list.length} edit(s).`);
    }
    if (files.length < build.parts) console.log(`Only ${files.length} answer(s) for ${build.parts} part(s): the rest of the glossary goes unchecked.`);

    const taken = {};
    const binding = findings.map(item => {
        const { item: kept, dropped } = bindingEdit(item, glossary);
        for (const d of dropped) taken[d] = (taken[d] || 0) + 1;
        return kept;
    });
    if (Object.keys(taken).length) {
        const what = { notes: 'note', quotesOnly: 'translation differing only in quotation marks', other: 'other field' };
        console.log(`Not taken from the earlier book: ${Object.entries(taken).map(([k, n]) => `${n} ${what[k]}`).join(', ')}.`);
    }

    const state = new ProjectState(ROOT, prefix);
    state.load();
    let applied;
    try {
        applied = applyGlossaryReview(state, { summary: summaries.join(' '), findings: binding }, {
            model: model || null, source: 'reference', reference: build.reference,
            fingerprint: build.glossaryFingerprint, quoteText: reference,
            // The published translation outranks a person's earlier decision.
            respectChecked: false,
            answerText: files.map(f => fs.readFileSync(path.join(dir, f), 'utf-8')).join('\n\n'),
        });
    } catch (e) {
        die(e.message);
    }
    const { review, rejected } = applied;
    const dropped = Object.entries(rejected).filter(([, n]) => n);
    console.log(`${review.findings.length} of ${findings.length} edit(s) passed the check` +
        `${dropped.length ? ` (dropped: ${dropped.map(([k, n]) => `${n} ${k}`).join(', ')})` : ''}.`);
    const fields = {};
    for (const f of review.findings) for (const k of Object.keys(f.fix || {})) fields[k] = (fields[k] || 0) + 1;
    if (Object.keys(fields).length) console.log(`They change: ${Object.entries(fields).map(([k, n]) => `${k} ${n}`).join(', ')}.`);
    for (const f of review.findings.slice(0, 20)) {
        const was = glossary[f.index] || {};
        console.log(`  ${f.entry}: ${Object.entries(f.fix || {}).map(([k, v]) => `${k} «${was[k] ?? ''}» → «${v}»`).join('; ')}`);
    }
    if (review.findings.length > 20) console.log(`  … and ${review.findings.length - 20} more.`);
    console.log('Recorded as the glossary review: open the glossary editor to accept or reject them.');
}
