/**
 * Thin a glossary that has grown past use: a model picks what a translator does
 * not need, a person accepts it in the glossary editor.
 *
 *   node src_v4/tools/glossary_prune.js build <project> [--target N]
 *       Write the request into projects/<project>/prune/prompt.txt: the
 *       instructions, the book's original and the whole glossary, each entry
 *       with the number of chunks it is found in and, for forms of one word,
 *       their group. One file for one chat of a model with a 1M window; the
 *       answer is a list of removals, small enough to come back in one go.
 *       --target is the size the glossary should come under (default 800).
 *
 *   node src_v4/tools/glossary_prune.js run <project> [--via cli|api] [--agent agy|claude] [--provider NAME] [--model NAME] [--effort LEVEL]
 *       Send the prompt instead of carrying it by hand: through a CLI agent, agy or claude, or
 *       with --via api to the large model's provider (core/chat_send.js),
 *       and save the answer as prune/answer.txt.
 *
 *   node src_v4/tools/glossary_prune.js apply <project> [--model NAME] [--replace]
 *       Read prune/answer*.txt, check every removal and record the ones that
 *       pass as the glossary review: nothing leaves the glossary until a person
 *       accepts it in the editor ("accept all" takes them in one go).
 *
 * Removals are checked by core/glossary_prune.js — a removal that would leave
 * another form of the same word behind is dropped — and by the glossary
 * review's own checks: an entry that does not exist, or one a person has
 * marked checked, stays. No quote is asked for:
 * every entry was extracted from the book, so a quote would prove nothing.
 */
import fs from 'fs';
import path from 'path';
import { ProjectState } from '../core/state_manager.js';
import { projectPaths } from '../core/paths.js';
import { countTokens } from '../core/tokenizer.js';
import { fingerprint } from '../core/book_call.js';
import { entryRegex } from '../core/text_stats.js';
import { pruneGroups, screenRemovals } from '../core/glossary_prune.js';
import { outstandingFindings } from '../core/glossary_review.js';
import { applyGlossaryReview } from '../stages/04_glossary_review.js';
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

if (!['build', 'run', 'apply'].includes(command) || !prefix) {
    die('Usage: node src_v4/tools/glossary_prune.js build <project> [--target N]\n' +
        '       node src_v4/tools/glossary_prune.js run <project> [--via cli|api] [--agent agy|claude] [--provider NAME] [--model NAME] [--effort LEVEL]\n' +
        '       node src_v4/tools/glossary_prune.js apply <project> [--model NAME] [--replace]');
}
const paths = projectPaths(ROOT, prefix);
if (!fs.existsSync(paths.state)) die(`No project "${prefix}" (looked for ${paths.state}).`);
if (!fs.existsSync(paths.glossary)) die('The project has no glossary yet: run the extraction first.');
const dir = path.join(paths.dir, 'prune');
const buildFile = path.join(dir, 'build.json');
const chatFile = path.join(dir, 'chat.json');
const glossary = JSON.parse(fs.readFileSync(paths.glossary, 'utf-8'));
const state = new ProjectState(ROOT, prefix);
state.load();
const chunks = state.getChunks();

if (command === 'build') {
    const target = Number(option('target')) || 800;
    const prompts = getPrompts(config.translation.promptLang).glossaryPrune;
    const targetLang = state.data.metadata?.targetLanguage || config.translation.targetLanguage;

    const groups = pruneGroups(glossary);
    const row = (t, i) => {
        const re = entryRegex(t);
        return {
            original: t.original,
            translation: t.translation,
            type: t.type || undefined,
            // What the translator is shown of a note.
            notes: String(t.notes || '').slice(0, 120) || undefined,
            chunks: chunks.filter(c => re.test(c.original)).length,
            group: groups[i] ?? undefined,
            checked: t.checked ? true : undefined,
        };
    };
    // Forms of one word side by side, where the first of them stands.
    const order = [];
    const placed = new Set();
    glossary.forEach((_, i) => {
        if (placed.has(i)) return;
        const together = groups[i] == null ? [i] : glossary.map((_, j) => j).filter(j => groups[j] === groups[i]);
        for (const j of together) { placed.add(j); order.push(j); }
    });
    const rows = order.map(i => row(glossary[i], i));

    const text = [prompts.system(targetLang, glossary.length, target),
        prompts.book(chunks.map(c => c.original).join('')), prompts.glossary(rows)].join('\n\n');
    fs.mkdirSync(dir, { recursive: true });
    const out = path.join(dir, 'prompt.txt');
    fs.writeFileSync(out, text);
    writeFileAtomic(buildFile, JSON.stringify({
        glossaryFingerprint: fingerprint(JSON.stringify(glossary)),
        size: glossary.length,
        target,
        createdAt: new Date().toISOString(),
    }, null, 2));

    const once = rows.filter(r => r.chunks <= 1).length;
    console.log(`Glossary: ${glossary.length} entries, ${once} found in one chunk, ${new Set(groups.filter(g => g != null)).size} group(s) of forms. Target: under ${target}.`);
    console.log(`  ${out} — ~${Math.round(countTokens(text) / 1000)}k tokens`);
    console.log(`Give it to a NEW chat of a model with a 1M window, save the answer as ${path.join(dir, 'answer.txt')} — ` +
        `or send it (add --agent claude for claude instead of agy, --via api for the API): node src_v4/tools/glossary_prune.js run ${prefix}.`);
    console.log(`Then: node src_v4/tools/glossary_prune.js apply ${prefix}`);
}

if (command === 'run') {
    if (!fs.existsSync(buildFile)) die(`Nothing built: run "build" first (${buildFile}).`);
    const build = JSON.parse(fs.readFileSync(buildFile, 'utf-8'));
    try {
        await sendPromptFiles([{ prompt: path.join(dir, 'prompt.txt'), answer: path.join(dir, 'answer.txt') }], {
            chatFile, builtAt: build.createdAt, ...sendOptions(option), stage: 'chat_prune',
            log: (line) => console.log(line),
        });
    } catch (e) {
        saveChatUsage(ROOT, prefix);
        die(e.message);
    }
    saveChatUsage(ROOT, prefix);
    console.log(`The answer is in. Next: node src_v4/tools/glossary_prune.js apply ${prefix}`);
}

if (command === 'apply') {
    if (!fs.existsSync(buildFile)) die(`Nothing built: run "build" first (${buildFile}).`);
    const build = JSON.parse(fs.readFileSync(buildFile, 'utf-8'));
    const replace = rest.includes('--replace');
    // Named on the command line, or the one the answer came from, if it was sent.
    const model = option('model') || (fs.existsSync(chatFile) ? JSON.parse(fs.readFileSync(chatFile, 'utf-8')).model : undefined);
    const bookText = chunks.map(c => c.original).join('\n');

    if (fs.existsSync(paths.review) && !replace) {
        const open = outstandingFindings(JSON.parse(fs.readFileSync(paths.review, 'utf-8')), glossary, bookText);
        const left = open.byRow.reduce((n, list) => n + list.length, 0) + open.additions.length;
        if (left) die(`The glossary review still has ${left} finding(s) not decided; this would replace it. Decide them first, or pass --replace.`);
    }

    const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => /^answer.*\.txt$/.test(f)).sort() : [];
    if (!files.length) die(`No answer: save it as ${path.join(dir, 'answer.txt')}.`);
    const findings = [];
    const summaries = [];
    for (const f of files) {
        let raw;
        try {
            raw = extractJson(fs.readFileSync(path.join(dir, f), 'utf-8'));
        } catch (e) {
            die(`${f}: no JSON could be read (${e.message}). Was the answer cut off?`);
        }
        const list = Array.isArray(raw) ? raw : (raw?.findings || []);
        findings.push(...list);
        if (raw?.summary) summaries.push(String(raw.summary).trim());
    }

    // A glossary edited since the build does not spoil the answer: a removal
    // names its entry by text and is checked against the glossary as it is now,
    // the forms of a word with it, and one naming an entry gone since is dropped
    // as unknown. So it is said, not refused.
    if (fingerprint(JSON.stringify(glossary)) !== build.glossaryFingerprint) {
        console.log(`The glossary changed since the request was built (${build.size} entries then, ${glossary.length} now): ` +
            'the removals are checked against it as it is now.');
    }
    let applied;
    try {
        applied = applyGlossaryReview(state, { summary: summaries.join(' '), findings }, {
            model: model || null, source: 'prune',
            checkQuote: false, screen: (list) => screenRemovals(list, glossary),
            answerText: files.map(f => fs.readFileSync(path.join(dir, f), 'utf-8')).join('\n\n'),
        });
    } catch (e) {
        die(e.message);
    }
    const { review, rejected } = applied;
    const dropped = Object.entries(rejected).filter(([, n]) => n);
    console.log(`${review.findings.length} of ${findings.length} removal(s) passed the check` +
        `${dropped.length ? ` (dropped: ${dropped.map(([k, n]) => `${n} ${k}`).join(', ')})` : ''}.`);
    console.log(`Accepted whole, they leave ${glossary.length - review.findings.length} of ${glossary.length} entries (target: under ${build.target}).`);
    const partial = review.rejectedFindings.filter(f => f.reason === 'partialForms').map(f => f.entry);
    if (partial.length) console.log(`Part of a group, kept: ${partial.slice(0, 30).join(', ')}${partial.length > 30 ? ` … and ${partial.length - 30} more` : ''}.`);
    console.log('Recorded as the glossary review: open the glossary editor to accept or reject them.');
}
