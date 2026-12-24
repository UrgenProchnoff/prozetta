/**
 * Prepare a book in one chat of a model with a 1M window: the glossary, then
 * the passport. Instead of extraction chunk by chunk and consolidation thirty
 * terms at a time, the model sees the whole book once and is asked for names,
 * then terms, then the passport — every task after the book, so the book is a
 * shared prefix the chat caches.
 *
 *   node src_v4/tools/prep.js init <txt/Book.txt> [--lang LANGUAGE] [--suffix CODE] [--tokens N] [--mode chat|chunks]
 *       Create the project from the book: cut it into chunks of about N tokens
 *       and set the target language. Without --tokens a chunk is as large as the
 *       mode wants it: config.batch.chunkTokens (5000) in a chat, the pipeline's
 *       chunk size (config.pipeline, about 1000) chunk by chunk. The mode is chat
 *       unless --mode says otherwise. No model is called — the stages of main.js create a
 *       project too, but each of them goes on to call one. The project is named
 *       after the file, as there.
 *
 *   node src_v4/tools/prep.js build <project> [--reference earlier_book.txt]
 *       Write projects/<project>/prep/prompt_1.txt … prompt_3.txt, to be pasted
 *       one after another into ONE chat. The first carries the instructions, the
 *       book and, when given, the published translation of the series' previous
 *       book, and asks for names; the second asks for terms, the third for the
 *       passport. Without --reference the earlier book can still be brought in
 *       later by tools/reference.js.
 *
 *       A fourth, prompt_4.txt, appears once answer_3.txt is in — written by `run`,
 *       `apply`, or the interface that took the answer — when that passport tells
 *       a story in the first or second person by several narrators: it asks the
 *       same chat where the point of view changes. Otherwise there is none.
 *
 *   node src_v4/tools/prep.js run <project> [--via cli|api] [--agent agy|claude] [--provider NAME] [--model NAME] [--effort LEVEL]
 *       Send the prompts instead of carrying them by hand: through a CLI agent, agy or claude,
 *       or with --via api to the large model's provider (core/chat_send.js),
 *       saving each answer as its turn ends, the fourth request included when
 *       the passport calls for it. Run again after a failure, it asks only for
 *       the answers still missing, in the same conversation.
 *
 *   node src_v4/tools/prep.js apply <project> [--only glossary|passport|pov]
 *                                   [--min-chunks N] [--model NAME] [--replace]
 *       Read prep/answer_1.txt (names), answer_2.txt (terms) and answer_3.txt
 *       (passport). The glossary is written straight away — hundreds of entries
 *       are no decision to take one at a time; the glossary review is there
 *       afterwards. Every form is checked against the text the way the cheat
 *       sheet will find it, and a word found in fewer than --min-chunks chunks
 *       (2) is dropped (core/glossary_prep.js). An existing glossary is replaced
 *       only with --replace, and kept as glossary.before-prep.json. The passport
 *       goes through the passport stage's own checks. answer_4.txt puts the
 *       point-of-view map into the passport and re-cuts the chunks on its
 *       boundaries, as nothing is translated yet (the passport stage's own
 *       applyPovMapAnswer).
 */
import fs from 'fs';
import path from 'path';
import { ProjectState } from '../core/state_manager.js';
import { projectPaths } from '../core/paths.js';
import { countTokens, stripInvisibleRuns, splitTextIntoChunks, chunkSizeFor, modeChunkSize } from '../core/tokenizer.js';
import { fingerprint } from '../core/book_call.js';
import { prepGlossary } from '../core/glossary_prep.js';
import { sendPromptFiles, sendOptions, saveChatUsage } from '../core/chat_send.js';
import { buildPassportPrompt, applyPassportAnswer, applyPovMapAnswer, syncPrepPovPrompt } from '../stages/03_passport.js';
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

if (!['init', 'build', 'run', 'apply'].includes(command) || !prefix) {
    die('Usage: node src_v4/tools/prep.js init <txt/Book.txt> [--lang LANGUAGE] [--suffix CODE] [--tokens N] [--mode chat|chunks]\n' +
        '       node src_v4/tools/prep.js build <project> [--reference earlier_book.txt]\n' +
        '       node src_v4/tools/prep.js run <project> [--via cli|api] [--agent agy|claude] [--provider NAME] [--model NAME] [--effort LEVEL]\n' +
        '       node src_v4/tools/prep.js apply <project> [--only glossary|passport|pov] [--min-chunks N] [--model NAME] [--replace]');
}
if (command === 'init') {
    const file = prefix;
    if (!fs.existsSync(file)) die(`No book "${file}": give the source text as a .txt file.`);
    const name = path.basename(file, path.extname(file));
    const state = new ProjectState(ROOT, name);
    state.load();
    if (state.getChunks().length) die(`Project "${name}" already exists, with ${state.getChunks().length} chunks.`);
    const meta = state.data.metadata;
    const lang = option('lang');
    const suffix = option('suffix');
    const mode = option('mode') || 'chat';
    if (!['chat', 'chunks'].includes(mode)) die('--mode takes chat or chunks.');
    const asked = option('tokens');
    if (asked !== undefined && !(Number(asked) >= 200)) die('--tokens takes a number of tokens a chunk, 200 or more.');
    if (suffix !== undefined && !/^[\w-]{1,20}$/.test(suffix)) die('--suffix takes 1-20 letters, digits, _ or -.');
    meta.sourceFile = file;
    meta.filePrefix = name;
    meta.targetLanguage = lang || meta.targetLanguage || config.translation.targetLanguage;
    meta.langSuffix = suffix || meta.langSuffix || config.translation.langSuffix;
    meta.mode = mode;
    meta.chunkSize = asked !== undefined ? chunkSizeFor(Number(asked)) : modeChunkSize(mode);
    state.setChunks(splitTextIntoChunks(stripInvisibleRuns(fs.readFileSync(file, 'utf-8')), [], meta.chunkSize));
    state.save();
    const chunks = state.getChunks();
    const tokens = chunks.reduce((n, c) => n + (c.tokens || 0), 0);
    console.log(`Project "${name}": ${chunks.length} chunks, ~${Math.round(tokens / 1000)}k tokens, ` +
        `about ${Math.round(tokens / chunks.length)} a chunk; translating into ${meta.targetLanguage} (_${meta.langSuffix}).`);
    console.log(mode === 'chat'
        ? `Next: node src_v4/tools/prep.js build ${name} [--reference earlier_book.txt]`
        : `Next: node src_v4/main.js --stage=extract --file=${file}`);
    process.exit(0);
}

const paths = projectPaths(ROOT, prefix);
if (!fs.existsSync(paths.state)) die(`No project "${prefix}" (looked for ${paths.state}).`);
const dir = path.join(paths.dir, 'prep');
const buildFile = path.join(dir, 'build.json');
// The agent conversation the answers came from, to continue it after a failure.
const chatFile = path.join(dir, 'chat.json');
const state = new ProjectState(ROOT, prefix);
state.load();
const chunks = state.getChunks();
if (!chunks.length) die('The project has no chunks yet: create it from the book first.');
const bookText = chunks.map(c => c.original).join('\n');
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

if (command === 'build') {
    const file = option('reference');
    if (file && !fs.existsSync(file)) die(`No reference file "${file}": give the earlier book's translation as a .txt.`);
    const reference = file ? stripInvisibleRuns(fs.readFileSync(file, 'utf-8')) : '';
    const prompts = getPrompts(config.translation.promptLang).prep;
    const targetLang = state.data.metadata?.targetLanguage || config.translation.targetLanguage;
    const passport = buildPassportPrompt(state);

    fs.mkdirSync(dir, { recursive: true });
    // Answers to an earlier build would be read as answers to this one.
    const old = fs.readdirSync(dir).filter(f => /^(prompt|answer)_\d+.*\.txt$|^chat\.json$/.test(f));
    if (old.some(f => f.startsWith('answer_'))) {
        const aside = path.join(dir, `old-${stamp()}`);
        fs.mkdirSync(aside);
        for (const f of old) fs.renameSync(path.join(dir, f), path.join(aside, f));
        console.log(`Earlier prompts and answers moved to ${aside}.`);
    } else {
        for (const f of old) fs.unlinkSync(path.join(dir, f));
    }

    const texts = [
        [prompts.system(targetLang, Boolean(reference)), prompts.book(bookText),
            reference && prompts.reference(reference), prompts.names()].filter(Boolean).join('\n\n'),
        prompts.terms(),
        prompts.passport(passport.system.trim(), passport.evidence),
    ];
    const written = texts.map((text, k) => {
        const out = path.join(dir, `prompt_${k + 1}.txt`);
        fs.writeFileSync(out, text);
        return { out, tokens: countTokens(text) };
    });
    writeFileAtomic(buildFile, JSON.stringify({
        reference: file ? path.relative(ROOT, path.resolve(file)) : null,
        referenceFingerprint: reference ? fingerprint(reference) : null,
        bookFingerprint: passport.fingerprint,
        createdAt: new Date().toISOString(),
    }, null, 2));

    const head = written[0].tokens;
    console.log(`Book: ${chunks.length} chunks, ~${Math.round(passport.tokens.book / 1000)}k tokens` +
        `${reference ? `; earlier book ${path.basename(file)}, ~${Math.round(countTokens(reference) / 1000)}k` : '; no earlier book'}.`);
    for (const w of written) console.log(`  ${w.out} — ~${Math.round(w.tokens / 1000)}k tokens`);
    console.log(`Every task re-reads the ~${Math.round(head / 1000)}k at the head of the chat: about ` +
        `${Math.round(head * 3 / 1000)}k input tokens for the three, plus reasoning and answers.`);
    console.log(`Paste them one after another into ONE chat of a model with a 1M window; save the answers as ` +
        `${path.join(dir, 'answer_1.txt')}, answer_2.txt and answer_3.txt — or send them (add --agent claude for claude instead of agy, --via api for the API): ` +
        `node src_v4/tools/prep.js run ${prefix}. Then: node src_v4/tools/prep.js apply ${prefix}`);
}

if (command === 'run') {
    if (!fs.existsSync(buildFile)) die(`Nothing built: run "build" first (${buildFile}).`);
    const build = JSON.parse(fs.readFileSync(buildFile, 'utf-8'));
    if (fingerprint(bookText) !== build.bookFingerprint) die('The book changed after the request was built (re-chunked or edited): build it again.');
    const items = () => fs.readdirSync(dir).filter(f => /^prompt_\d+\.txt$/.test(f))
        .sort((a, b) => parseInt(a.slice(7)) - parseInt(b.slice(7)))
        .map(f => ({ prompt: path.join(dir, f), answer: path.join(dir, f.replace(/^prompt/, 'answer')) }));
    const opts = { chatFile, builtAt: build.createdAt, ...sendOptions(option), stage: 'chat_prep', log: (line) => console.log(line) };
    try {
        // The passport may be answered already, and its fourth request not yet written.
        syncPrepPovPrompt(dir);
        await sendPromptFiles(items(), opts);
        if (syncPrepPovPrompt(dir) && !fs.existsSync(path.join(dir, 'answer_4.txt'))) {
            console.log('The passport names several narrators: asking the same chat where the point of view changes.');
            await sendPromptFiles(items(), opts);
        }
    } catch (e) {
        saveChatUsage(ROOT, prefix);
        die(e.message);
    }
    saveChatUsage(ROOT, prefix);
    console.log(`All answers are in. Next: node src_v4/tools/prep.js apply ${prefix}`);
}

if (command === 'apply') {
    if (!fs.existsSync(buildFile)) die(`Nothing built: run "build" first (${buildFile}).`);
    const build = JSON.parse(fs.readFileSync(buildFile, 'utf-8'));
    const only = option('only');
    const minChunks = Number(option('min-chunks')) || 2;
    // Named on the command line, or the one the answers came from, if they were sent.
    const model = option('model') || (fs.existsSync(chatFile) ? JSON.parse(fs.readFileSync(chatFile, 'utf-8')).model : null) || null;
    const replace = flag('replace');
    if (fingerprint(bookText) !== build.bookFingerprint) die('The book changed after the request was built (re-chunked or edited): build it again.');

    const answer = (n) => {
        const file = path.join(dir, `answer_${n}.txt`);
        if (!fs.existsSync(file)) return null;
        const text = fs.readFileSync(file, 'utf-8');
        try {
            return { text, raw: extractJson(text) };
        } catch (e) {
            die(`answer_${n}.txt: no JSON could be read (${e.message}). Was the answer cut off?`);
        }
    };

    if (only && !['glossary', 'passport', 'pov'].includes(only)) die('--only takes "glossary", "passport" or "pov".');
    if (!only || only === 'glossary') {
        const names = answer(1);
        const terms = answer(2);
        if (!names || !terms) die(`Both glossary answers are needed: ${path.join(dir, 'answer_1.txt')} (names) and answer_2.txt (terms).`);

        const existing = fs.existsSync(paths.glossary) ? JSON.parse(fs.readFileSync(paths.glossary, 'utf-8')) : [];
        if (existing.length && !replace) die(`The project already has a glossary of ${existing.length} entries. Pass --replace to replace it (a copy is kept).`);

        let reference = '';
        if (build.reference) {
            const file = path.resolve(ROOT, build.reference);
            reference = fs.existsSync(file) ? stripInvisibleRuns(fs.readFileSync(file, 'utf-8')) : '';
            if (!reference || fingerprint(reference) !== build.referenceFingerprint) {
                console.log(`${build.reference} is gone or changed since the build: quotes from it are not checked.`);
                reference = '';
            }
        }

        const { glossary, report } = prepGlossary({ names: names.raw, terms: terms.raw }, chunks, { reference, minChunks });

        if (existing.length) {
            const kept = fs.existsSync(path.join(paths.dir, 'glossary.before-prep.json'))
                ? path.join(paths.dir, `glossary.before-prep.${stamp()}.json`)
                : path.join(paths.dir, 'glossary.before-prep.json');
            fs.copyFileSync(paths.glossary, kept);
            console.log(`The old glossary is kept as ${path.basename(kept)}.`);
            // Its findings name entries of the glossary being replaced.
            if (fs.existsSync(paths.review)) {
                const aside = path.join(paths.dir, `glossary_review.before-prep.${stamp()}.json`);
                fs.renameSync(paths.review, aside);
                console.log(`Its review is moved aside as ${path.basename(aside)}.`);
            }
        }
        writeFileAtomic(paths.glossary, JSON.stringify(glossary, null, 2));
        // What was dropped and why, for the interface to show: in a log it
        // scrolls away with the rest.
        writeFileAtomic(path.join(dir, 'report.json'), JSON.stringify({
            appliedAt: new Date().toISOString(), minChunks, entries: glossary.length,
            withReference: Boolean(reference), ...report,
        }, null, 2));

        const list = (items) => items.length > 15 ? `${items.slice(0, 15).join(', ')} … (+${items.length - 15})` : items.join(', ');
        console.log(`Glossary: ${glossary.length} entries — ${report.names} names and ${report.terms} terms with their forms.`);
        if (report.single.length) console.log(`Dropped, found in fewer than ${minChunks} chunks: ${report.single.length} — ${list(report.single)}`);
        if (report.notFound.length) console.log(`Dropped, not found in the text: ${report.notFound.length} — ${list(report.notFound)}`);
        if (report.missingForms.length) console.log(`Forms not in the text, dropped: ${report.missingForms.length} — ${list(report.missingForms)}`);
        if (report.taken.length) console.log(`Already claimed by an earlier entry, dropped: ${report.taken.length} — ${list(report.taken)}`);
        if (reference) {
            console.log(`Taken from the earlier book with a quote found there: ${report.confirmed}.`);
            if (report.unconfirmed.length) console.log(`Quote NOT found in the earlier book — check these by hand: ${list(report.unconfirmed)}`);
        }
    }

    if (!only || only === 'passport') {
        const passport = answer(3);
        if (!passport) {
            if (only) die(`No passport answer: save it as ${path.join(dir, 'answer_3.txt')}.`);
            console.log(`No passport answer yet (${path.join(dir, 'answer_3.txt')}): apply it later with --only passport.`);
        } else {
            try {
                applyPassportAnswer(state, passport.raw, {
                    model: model || 'unnamed (run by hand)', source: 'prep',
                    fingerprint: build.bookFingerprint, answerText: passport.text,
                });
            } catch (e) {
                die(`Passport: ${e.message}`);
            }
        }
    }

    if (!only || only === 'pov') {
        if (!syncPrepPovPrompt(dir)) {
            if (only) die('The passport answer calls for no point-of-view map: one narrator, or a story told in the third person.');
        } else {
            const pov = answer(4);
            if (!pov) {
                const how = `Send it (node src_v4/tools/prep.js run ${prefix}), or paste it into the same chat and save the answer as ` +
                    `${path.join(dir, 'answer_4.txt')}; then: node src_v4/tools/prep.js apply ${prefix} --only pov`;
                if (only) die(`No answer to ${path.join(dir, 'prompt_4.txt')} yet. ${how}`);
                console.log(`The passport names several narrators, and where each one tells the story is asked by ` +
                    `${path.join(dir, 'prompt_4.txt')}. ${how}`);
            } else {
                try {
                    applyPovMapAnswer(state, pov.raw, { model: model || 'unnamed (run by hand)', fingerprint: build.bookFingerprint });
                } catch (e) {
                    die(`Point-of-view map: ${e.message}`);
                }
                // Re-cut on the boundaries, the book is the same text in other
                // chunks: the build still holds for it, and is told so.
                const now = fingerprint(state.getChunks().map(c => c.original).join('\n'));
                if (now !== build.bookFingerprint) {
                    writeFileAtomic(buildFile, JSON.stringify({ ...build, bookFingerprint: now, recutAt: new Date().toISOString() }, null, 2));
                }
            }
        }
    }
}
