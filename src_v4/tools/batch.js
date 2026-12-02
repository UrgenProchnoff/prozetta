/**
 * Translate a book in batches by hand, one chat carrying the book.
 *
 *   node src_v4/tools/batch.js next   <project> [--size N] [--from N] [--new-chat] [--file] [--force]
 *       Build the next turn into projects/<project>/batch/turn_NNN.txt. Paste it
 *       into the chat — a new one when the tool says so. With --file (or
 *       config.batch.answerToFile) the model is asked to write its answer to
 *       <project>_answer_NNN.txt with code execution instead of into the chat.
 *
 *   node src_v4/tools/batch.js fix    <project> [--size N] [--new-chat] [--file] [--force]
 *       Build a turn of fixes: the chunks with advice queued on them — findings
 *       of the whole-book review accepted on its page, advice written by hand —
 *       each with its translation as it is now, to be given back corrected.
 *       Answered and imported like any turn.
 *
 *   node src_v4/tools/batch.js import <project> [answer files...] [--turn N]
 *       Read the model's answer — by default every batch/answer_NNN*.txt of the
 *       last turn, in name order, so a paused answer and its continuation can be
 *       saved as answer_007.txt and answer_007b.txt, and the file the model
 *       wrote, taken from the downloads folder — check it and write the
 *       accepted chunks into the project. Refused chunks go into the next turn.
 *
 *   node src_v4/tools/batch.js summary <project>
 *       Build a request for the current chat to sum up the decisions it has
 *       taken — names and words outside the hints, address, voices, recurring
 *       phrases — into batch/summary_prompt_N.txt, for when the chat nears its
 *       limit (~900k). The answer, saved as batch/summary_N.txt, closes chat N:
 *       the next turn opens a new chat with the summary at its head, and every
 *       later new chat takes the latest summary there is.
 *
 *   node src_v4/tools/batch.js status <project> [--chat-tokens N]
 *
 * --chat-tokens N, on import or status: the chat's size as the console shows
 * it. A thinking model's reasoning stays in the chat unseen here; the figure
 * measures it, so a new chat opens before the old one overflows.
 *
 * See core/batch_turns.js for what a turn holds and what an answer must pass.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { ProjectState } from '../core/state_manager.js';
import { projectPaths } from '../core/paths.js';
import { loadPassport, isEmptyPassport } from '../core/passport.js';
import { placeNotes } from '../core/note_bounds.js';
import {
    buildTurn, buildFixTurn, dropUnansweredTurn, importAnswer, emptySession, compressRange,
    reportChat, chatEstimate, thinkingPerTurn,
} from '../core/batch_turns.js';
import { writeFileAtomic } from '../utils/atomic_write.js';
import config from '../config.js';
import { getPrompts } from '../prompts.js';

const ROOT = process.cwd();
const [, , command, prefix, ...rest] = process.argv;

function flag(name) {
    const at = rest.indexOf(`--${name}`);
    if (at === -1) return false;
    rest.splice(at, 1);
    return true;
}
function option(name) {
    const at = rest.indexOf(`--${name}`);
    if (at === -1) return undefined;
    const value = rest[at + 1];
    rest.splice(at, 2);
    return value;
}
function die(message) {
    console.error(message);
    process.exit(1);
}

if (!['next', 'fix', 'import', 'summary', 'status'].includes(command) || !prefix) {
    die('Usage: node src_v4/tools/batch.js next   <project> [--size N] [--from N] [--new-chat] [--file] [--force]\n' +
        '       node src_v4/tools/batch.js fix    <project> [--size N] [--new-chat] [--file] [--force]\n' +
        '       node src_v4/tools/batch.js import <project> [answer files...] [--turn N] [--chat-tokens N]\n' +
        '       node src_v4/tools/batch.js summary <project>\n' +
        '       node src_v4/tools/batch.js status <project> [--chat-tokens N]');
}

const paths = projectPaths(ROOT, prefix);
if (!fs.existsSync(paths.state)) die(`No project "${prefix}" (looked for ${paths.state}).`);

const pad = n => String(n).padStart(3, '0');
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Named after the book, so answers of two books in one downloads folder do not
// mix; the browser may add " (1)" to a repeated name.
const answerFileName = n => `${prefix}_answer_${pad(n)}.txt`;
const downloaded = n => new RegExp(`^${escapeRe(answerFileName(n).replace(/\.txt$/, ''))}[^/]*\\.txt$`);
function downloadDirs() {
    const home = os.homedir();
    return [process.env.XDG_DOWNLOAD_DIR, path.join(home, 'Downloads'), path.join(home, 'Загрузки')]
        .filter((d, i, all) => d && all.indexOf(d) === i && fs.existsSync(d));
}
// A chat's summary of its decisions, saved by hand: batch/summary_N.txt for chat N.
const summaryFile = n => path.join(paths.batchDir, `summary_${n}.txt`);
const readSummary = n => (fs.existsSync(summaryFile(n)) ? fs.readFileSync(summaryFile(n), 'utf-8').trim() : '');
/** The latest summary written by chat `upTo` or an earlier one: each carries the one before it over. */
function latestSummary(upTo) {
    for (let n = upTo; n >= 1; n--) {
        const text = readSummary(n);
        if (text) return { n, text };
    }
    return null;
}
const readSession = () => (fs.existsSync(paths.batch) ? JSON.parse(fs.readFileSync(paths.batch, 'utf-8')) : emptySession());
const writeSession = s => writeFileAtomic(paths.batch, JSON.stringify(s, null, 2));

const state = new ProjectState(ROOT, prefix);
state.load();
const chunks = state.getChunks();
let session = readSession();

const settings = {
    size: Number(config.batch.size),
    epochTokens: Number(config.batch.epochTokens),
    seedTokens: Number(config.batch.seedTokens),
    thinkingPerTurn: Number(config.batch.thinkingPerTurn),
};
// The chat's size as the console shows it, read off by a person.
const chatTokensArg = option('chat-tokens');
const chatTokens = chatTokensArg ? Number(chatTokensArg) : undefined;
const queuedChunks = () => chunks.map((_, i) => i + 1)
    .filter(id => chunks[id - 1].translation && (chunks[id - 1].advice || []).some(a => String(a?.advice || '').trim()));
const chatLine = () => `chat ${session.epoch}: ~${Math.round(chatEstimate(session, settings) / 1000)}k of ${Math.round(settings.epochTokens / 1000)}k`
    + ` (turns and answers ${Math.round(session.epochTokens / 1000)}k + reasoning ~${Math.round(thinkingPerTurn(session, settings) / 1000)}k a turn`
    + `${session.chatReport?.epoch === session.epoch ? ', measured' : ', assumed'})`;

if (command === 'status') {
    const done = chunks.filter(c => c.translation).length;
    const last = session.turns.at(-1);
    if (chatTokens) {
        session = reportChat(session, chatTokens);
        writeSession(session);
    }
    console.log(`Chunks translated: ${done} of ${chunks.length}.`);
    console.log(`Turns: ${session.turns.length}; ${chatLine()}.`);
    if (last) console.log(`Last turn ${last.n}: chunks ${compressRange(last.chunks)}, ${last.importedAt ? 'imported' : 'waiting for its answer'}.`);
    if (session.epoch && readSummary(session.epoch)) console.log(`Chat ${session.epoch} has written its summary: the next turn opens a new chat.`);
    if (session.redo.length) console.log(`To ask for again: ${compressRange(session.redo.map(r => r.id))}.`);
    const waiting = queuedChunks();
    if (waiting.length) console.log(`Advice queued on ${waiting.length} chunk(s), for \`fix\`: ${compressRange(waiting)}.`);
}

if (command === 'summary') {
    const last = session.turns.at(-1);
    if (!session.epoch || !last) die('No chat yet: there is nothing to sum up.');
    if (!last.importedAt) die(`Turn ${last.n} has no answer imported yet. Import it first: the summary is asked for after it.`);
    const n = session.epoch;
    fs.mkdirSync(paths.batchDir, { recursive: true });
    const file = path.join(paths.batchDir, `summary_prompt_${n}.txt`);
    fs.writeFileSync(file, getPrompts(config.translation.promptLang).batch.summary());
    console.log(`>>> Paste ${file} into the SAME chat (chat ${n}, ${chatLine()}).`);
    console.log(`Save the answer as ${summaryFile(n)}: the next turn then opens a new chat with it.`);
}

if (command === 'next' || command === 'fix') {
    const last = session.turns.at(-1);
    if (last && !last.importedAt) {
        if (!flag('force')) {
            die(`Turn ${last.n} has no answer imported yet. Import it, or rebuild it with --force.`);
        }
        session = dropUnansweredTurn(session);
    }
    const size = option('size');
    if (size) settings.size = Number(size);
    const toFile = flag('file') || Boolean(config.batch.answerToFile);
    const from = option('from');
    const promptLang = config.translation.promptLang;
    const glossary = fs.existsSync(paths.glossary) ? JSON.parse(fs.readFileSync(paths.glossary, 'utf-8')) : [];
    const passport = loadPassport(paths.passport);
    if (!isEmptyPassport(passport)) passport.notes = placeNotes(passport.notes, chunks);

    // A chat that has written its summary is done with: the next turn opens a
    // new chat. Every new chat takes the latest summary there is.
    const closed = Boolean(readSummary(session.epoch));
    const summary = latestSummary(session.epoch);
    const input = {
        chunks, glossary, passport, promptLang,
        prompts: getPrompts(promptLang),
        targetLang: state.data.metadata?.targetLanguage || config.translation.targetLanguage,
        session, settings,
        newChat: flag('new-chat') || closed,
        answerFile: toFile ? answerFileName : undefined,
        decisions: summary?.text,
    };
    const built = command === 'fix'
        ? buildFixTurn(input)
        : buildTurn({ ...input, from: from ? Number(from) : undefined });
    if (!built) {
        console.log(command === 'fix'
            ? 'Nothing to fix: no chunk has advice queued. Accept findings on the review page first.'
            : 'Nothing left to send: every chunk has a translation.');
        process.exit(0);
    }
    const { turn, text } = built;
    fs.mkdirSync(paths.batchDir, { recursive: true });
    const file = path.join(paths.batchDir, `turn_${pad(turn.n)}.txt`);
    fs.writeFileSync(file, text);
    writeSession(built.session);

    console.log(`Turn ${turn.n}${turn.kind === 'fix' ? ' (fixes)' : ''}: chunks ${compressRange(turn.chunks)}${turn.redo.length ? ` (again: ${compressRange(turn.redo)})` : ''}, ~${turn.tokens} tokens.`);
    if (turn.kind === 'fix') {
        const left = queuedChunks().filter(id => !turn.chunks.includes(id));
        if (left.length) console.log(`Advice waits on ${left.length} more chunk(s) for the next fix turn: ${compressRange(left)}.`);
    }
    session = built.session;
    if (turn.newChat && closed) console.log(`Chat ${turn.epoch - 1} wrote its summary: it is closed.`);
    if (turn.newChat && turn.epoch > 1) {
        console.log(summary ? `The new chat opens with the summary of chat ${summary.n}.`
            : 'No summary of decisions to open the new chat with (see `summary`).');
    }
    console.log(turn.newChat
        ? `>>> Open a NEW chat (chat ${turn.epoch}) and paste ${file}`
        : `>>> Paste ${file} into the same chat (${chatLine()}).`);
    console.log(turn.answerFile
        ? `The model will write ${turn.answerFile}: download it, and the import will find it in the downloads folder.`
        : `Save the answer as ${path.join(paths.batchDir, `answer_${pad(turn.n)}.txt`)} — a continuation as answer_${pad(turn.n)}b.txt.`);
}

if (command === 'import') {
    const turnArg = option('turn');
    const turn = turnArg ? session.turns.find(t => t.n === Number(turnArg)) : session.turns.at(-1);
    if (!turn) die('No turn to import an answer for.');
    let files = rest;
    if (!files.length) {
        fs.mkdirSync(paths.batchDir, { recursive: true });
        // A file the model wrote is downloaded by the browser; bring it in
        // beside the turn, so the downloads folder is not where a book lives.
        // Only one written after the turn was built: an older one of the same
        // name is from an earlier run of this book.
        const built = Date.parse(turn.createdAt);
        for (const dir of downloadDirs()) {
            for (const f of fs.readdirSync(dir)) {
                if (!downloaded(turn.n).test(f)) continue;
                const from = path.join(dir, f);
                if (fs.statSync(from).mtimeMs < built) continue;
                const to = path.join(paths.batchDir, f);
                fs.copyFileSync(from, to);
                fs.unlinkSync(from);
                console.log(`Took ${from} → ${to}`);
            }
        }
        const mine = new RegExp(`^(answer_${pad(turn.n)}|${escapeRe(answerFileName(turn.n).replace(/\.txt$/, ''))})[^/]*\\.txt$`);
        files = fs.readdirSync(paths.batchDir).filter(f => mine.test(f)).sort().map(f => path.join(paths.batchDir, f));
        if (!files.length) die(`No answer for turn ${turn.n}: save it as ${path.join(paths.batchDir, `answer_${pad(turn.n)}.txt`)}.`);
    }
    const answer = files.map(f => fs.readFileSync(f, 'utf-8')).join('\n');

    let result;
    try {
        result = importAnswer({ chunks, session, answer, turnNumber: turn.n, chatTokens });
    } catch (e) {
        die(e.message);
    }
    for (const [index, fields] of result.updates) state.updateChunk(index, fields);
    state.save();
    writeSession(result.session);

    const { report } = result;
    console.log(`Turn ${report.turn}: ${files.length} file(s), ${report.accepted.length} chunk(s) accepted, ${report.refused.length} refused.`);
    for (const a of report.accepted) {
        if (!a.warnings.length) continue;
        const said = a.warnings.map(w => ({
            paragraphs: () => `paragraphs ${w.original} → ${w.translation}`,
            length: () => `length ×${w.ratio}`,
            latin: () => `Latin among Russian: ${w.words.join(', ')}`,
            mixedScript: () => `mixed scripts: ${w.words.join(', ')}`,
            markdownRemoved: () => `markdown removed (${w.count})`,
            unchanged: () => 'nothing changed',
            rewritten: () => `rewritten, ${Math.round(w.kept * 100)}% of the old text kept`,
        }[w.code]())).join('; ');
        console.log(`  ${String(a.id).padStart(4)}  ${said}`);
    }
    for (const r of report.refused) {
        console.log(`  ${String(r.id).padStart(4)}  REFUSED: ${r.reason.code}${r.reason.other ? ` (text of ${r.reason.other})` : ''}`);
    }
    if (report.duplicates.length) {
        console.log(`  Given twice, the later copy kept: ${report.duplicates.map(d => `${d.id} (${d.before} → ${d.after} chars)`).join(', ')}`);
    }
    if (report.outside.length) console.log(`  Not asked for in this turn, ignored: ${report.outside.join(', ')}`);
    if (report.refused.length) {
        console.log(turn.kind === 'fix'
            ? 'The refused chunks keep their advice and go first into the next fix turn.'
            : 'The refused chunks go first into the next turn.');
    }
    session = result.session;
    console.log(`Now ${chatLine()}.`);
}
