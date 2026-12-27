/**
 * Thin a glossary that has grown past use: a model picks what a translator does
 * not need, a person accepts it in the glossary editor.
 *
 *   node src_v4/tools/glossary_prune.js build <project> [--target N]
 *       Write the request into projects/<project>/prune/prompt.txt: the
 *       instructions, the book's original and the whole glossary, a row per
 *       word with its forms and the number of chunks any of them is found in. One file for one chat of a model with a 1M window; the
 *       answer is a list of removals, small enough to come back in one go.
 *       --target is how many words the glossary should come under (default 800).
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
 * core/glossary_prune.js turns the answer into removals of whole words: every
 * form of a word goes with it, and a word stays when a person has marked any of
 * its entries checked. The glossary review's own checks follow: an entry that
 * does not exist is dropped. No quote is asked for:
 * every entry was extracted from the book, so a quote would prove nothing.
 */
import fs from 'fs';
import path from 'path';
import { ProjectState } from '../core/state_manager.js';
import { projectPaths } from '../core/paths.js';
import { countTokens } from '../core/tokenizer.js';
import { fingerprint } from '../core/book_call.js';
import { chunkFinder } from '../core/text_stats.js';
import { glossaryWords, wordRemovals } from '../core/glossary_prune.js';
import { outstandingFindings } from '../core/glossary_review.js';
import { loadPassport } from '../core/passport.js';
import { applyGlossaryReview, wholeInChat } from '../stages/04_glossary_review.js';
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

    const words = glossaryWords(glossary);
    const foundIn = chunkFinder(chunks.map(c => String(c.original || '')));
    const rows = words.map(({ head, members, checked }) => {
        const t = glossary[head];
        const forms = members.filter(i => i !== head).map(i => glossary[i].original);
        return {
            original: t.original,
            translation: t.translation,
            type: t.type || undefined,
            // What the translator is shown of a note.
            notes: String(t.notes || '').slice(0, 120) || undefined,
            forms: forms.length ? forms : undefined,
            chunks: new Set(members.flatMap(i => [...foundIn(glossary[i])])).size,
            checked: checked ? true : undefined,
        };
    });

    const text = [prompts.system(targetLang, words.length, target, wholeInChat(state)),
        prompts.book(chunks.map(c => c.original).join('')), prompts.glossary(rows)].join('\n\n');
    fs.mkdirSync(dir, { recursive: true });
    const out = path.join(dir, 'prompt.txt');
    fs.writeFileSync(out, text);
    writeFileAtomic(buildFile, JSON.stringify({
        glossaryFingerprint: fingerprint(JSON.stringify(glossary)),
        size: glossary.length,
        words: words.length,
        target,
        createdAt: new Date().toISOString(),
    }, null, 2));

    const once = rows.filter(r => r.chunks <= 1).length;
    console.log(`Glossary: ${words.length} words in ${glossary.length} entries, ${once} of the words found in one chunk. Target: under ${target} words.`);
    if (words.length < target) console.log('It is under the target already: a clean-up is not needed, though it can still be sent.');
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
        const open = outstandingFindings(JSON.parse(fs.readFileSync(paths.review, 'utf-8')), glossary, bookText, loadPassport(paths.passport));
        const left = open.count;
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
    // names its word by text and is worked out against the glossary as it is
    // now, and one naming an entry gone since is dropped as unknown. So it is
    // said, not refused.
    if (fingerprint(JSON.stringify(glossary)) !== build.glossaryFingerprint) {
        console.log(`The glossary changed since the request was built (${build.size} entries then, ${glossary.length} now): ` +
            'the removals are checked against it as it is now.');
    }
    const { list, reasons } = wordRemovals(findings, glossary);
    let applied;
    try {
        applied = applyGlossaryReview(state, { summary: summaries.join(' '), findings: list }, {
            model: model || null, source: 'prune',
            checkQuote: false, screen: () => reasons,
            answerText: files.map(f => fs.readFileSync(path.join(dir, f), 'utf-8')).join('\n\n'),
        });
    } catch (e) {
        die(e.message);
    }
    const { review, rejected } = applied;
    const dropped = Object.entries(rejected).filter(([, n]) => n);
    console.log(`${review.findings.length} of ${list.length} removal(s) passed the check` +
        `${dropped.length ? ` (dropped: ${dropped.map(([k, n]) => `${n} ${k}`).join(', ')})` : ''}.`);
    const gone = review.findings.reduce((n, f) => n + 1 + (f.removeForms?.length || 0), 0);
    console.log(`Accepted whole, they leave ${glossaryWords(glossary).length - review.findings.length} words in ${glossary.length - gone} entries (target: under ${build.target} words).`);
    console.log('Recorded as the glossary review: open the glossary editor to accept or reject them.');
}
