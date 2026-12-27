/**
 * Translate a book in batches by hand, one chat carrying the book.
 *
 *   node src_v4/tools/batch.js next   <project> [--size N] [--from N] [--new-chat|--same-chat] [--file] [--force]
 *       Build the next turn into projects/<project>/batch/turn_NNN.txt. Paste it
 *       into the chat — a new one when the tool says so. With --file (or
 *       config.batch.answerToFile) the model is asked to write its answer to
 *       <project>_answer_NNN.txt with code execution instead of into the chat.
 *
 *   node src_v4/tools/batch.js fix    <project> [--size N] [--new-chat|--same-chat] [--file] [--force]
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
 *       limit (~850k). The answer, saved as batch/summary_N.txt, closes chat N:
 *       the next turn opens a new chat with the summary at its head, and every
 *       later new chat takes the latest summary there is.
 *
 *   node src_v4/tools/batch.js run    <project> [--turns N] [--size N] [--fix] [--new-chat|--same-chat]
 *                                     [--no-summary] [--via cli|api] [--agent agy|claude] [--provider NAME]
 *                                     [--model NAME] [--effort LEVEL] [--glossary whole|chunks] [--force] [--dry-run]
 *       The same turns, sent instead of pasted: build, send, save the answer as
 *       batch/answer_NNN.txt, import — --turns of them, or until the book is
 *       done (with --fix, the fixes). When a chat is full, it is asked for its
 *       summary of decisions before the new one opens with it; --no-summary
 *       opens it without. A turn nothing was accepted of stops the run.
 *       --dry-run sends and writes nothing: it prints, as one line of JSON, what
 *       the next turn would be and how many tokens would go.
 *
 *       --via cli (the default): a command-line agent, --agent agy
 *       (core/agy_chat.js) or claude (core/claude_chat.js); without --agent, the
 *       one holding the current chat, or agy. Another agent than that one opens
 *       a new chat, after the old one's summary by its own agent. Each chat is
 *       one conversation of the agent's, recorded in the session, so the next turn
 *       continues it and its earlier turns come from the cache. The chat's size
 *       after a turn is the agent's own count, as --chat-tokens would be. A chat
 *       opened by hand cannot be continued: go on by hand, or --new-chat.
 *
 *       --via api: the large model's provider, or --provider (core/api_chat.js).
 *       Every turn sends the chat again from its files, so any chat can be
 *       continued. A chat is kept under the provider's chatTokens, or
 *       pipeline.bookCallTokenBudget without one, and a turn under what one
 *       answer can hold.
 *
 *   node src_v4/tools/batch.js drop   <project>
 *       Take back the last turn while it has no answer imported: the session
 *       is as it was before the turn was built, its file is removed, and an
 *       answer already saved for it is kept as dropped_answer_NNN*.txt, so the
 *       turn built next in its place does not take it for its own.
 *
 *   node src_v4/tools/batch.js status <project> [--chat-tokens N]
 *
 * --same-chat: the next turn goes on in the current chat even where the estimate
 * says it is full — for when the console's own count shows room still. Not
 * for a chat that has written its summary; with run, for its first turn only.
 *
 * --size N, chunks a turn: kept in the session, separately for turns of
 * translation and of fixes, and used from then on until another is given.
 * Until one is, config.batch.size.
 *
 * --glossary whole|chunks: how a chat this turn opens is given the glossary —
 * all of it at the head with a short reminder a turn, or the hints each chunk
 * needs beside it. Until given, config.batch.wholeGlossary. A chat already open
 * goes on the way it was opened.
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
import { describeUsage } from '../core/agy_chat.js';
import { countTokens } from '../core/tokenizer.js';
import { sendChat, sendOptions, batchSettings, chatModel, viaName } from '../core/chat_send.js';
import { agentOf } from '../core/cli_agents.js';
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

if (!['next', 'fix', 'import', 'summary', 'drop', 'status', 'run'].includes(command) || !prefix) {
    die('Usage: node src_v4/tools/batch.js next   <project> [--size N] [--from N] [--new-chat|--same-chat] [--file] [--force]\n' +
        '       node src_v4/tools/batch.js fix    <project> [--size N] [--new-chat|--same-chat] [--file] [--force]\n' +
        '       node src_v4/tools/batch.js import <project> [answer files...] [--turn N] [--chat-tokens N]\n' +
        '       node src_v4/tools/batch.js summary <project>\n' +
        '       node src_v4/tools/batch.js run    <project> [--turns N] [--size N] [--fix] [--new-chat|--same-chat] [--no-summary]\n' +
        '                                         [--via cli|api] [--agent agy|claude] [--provider NAME] [--model NAME]\n' +
        '                                         [--effort LEVEL] [--glossary whole|chunks] [--force] [--dry-run]\n' +
        '       node src_v4/tools/batch.js drop   <project>\n' +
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

// By API a chat is sized differently, so who sends is settled before a turn is.
let sending = { via: 'cli' };
if (command === 'run') {
    try { sending = sendOptions(option); } catch (e) { die(e.message); }
}
const byApi = sending.via === 'api';
const holder = (epoch) => agentOf(session.agents, epoch);
if (!byApi) sending.agent ||= holder(session.epoch);
// A conversation is one agent's: another one opens a chat of its own.
const changesAgent = () => !byApi && Boolean(session.conversations?.[session.epoch]) && holder(session.epoch) !== sending.agent;
const settings = batchSettings(sending.via, sending);
const glossaryWay = option('glossary');
if (glossaryWay !== undefined) {
    if (!['whole', 'chunks'].includes(glossaryWay)) die('--glossary takes whole or chunks.');
    settings.wholeGlossary = glossaryWay === 'whole';
}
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

if (command === 'drop') {
    const last = session.turns.at(-1);
    if (!last) die('No turn to take back.');
    if (last.importedAt) die(`Turn ${last.n} has its answer imported: it cannot be taken back.`);
    const aside = takeBack();
    console.log(`Turn ${last.n}${last.kind === 'fix' ? ' (fixes)' : ''}, chunks ${compressRange(last.chunks)}, taken back: all is as before it was built.`);
    for (const f of aside) console.log(`Its answer is kept aside as ${f}.`);
    if (session.epoch) console.log(`Now ${chatLine()}.`);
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

/** The files holding turn n's answer: saved by hand, in pieces, or by a run. */
function answerFiles(n) {
    const mine = new RegExp(`^(answer_${pad(n)}|${escapeRe(answerFileName(n).replace(/\.txt$/, ''))})[^/]*\\.txt$`);
    return fs.readdirSync(paths.batchDir).filter(f => mine.test(f)).sort().map(f => path.join(paths.batchDir, f));
}

/**
 * Take back the last turn, which has no answer imported. Its number goes to
 * the next turn built, so an answer saved for it is put aside: the new turn
 * would otherwise be imported with it.
 */
function takeBack() {
    const last = session.turns.at(-1);
    session = dropUnansweredTurn(session);
    writeSession(session);
    if (!fs.existsSync(paths.batchDir)) return [];
    const turnFile = path.join(paths.batchDir, `turn_${pad(last.n)}.txt`);
    if (fs.existsSync(turnFile)) fs.unlinkSync(turnFile);
    return answerFiles(last.n).map(f => {
        const aside = path.join(paths.batchDir, `dropped_${path.basename(f)}`);
        fs.renameSync(f, aside);
        return aside;
    });
}

/** A chat as its files have it: every answered turn and its answer, in order. */
function chatHistory(epoch) {
    return session.turns.filter(t => t.epoch === epoch && t.importedAt).map(t => {
        const file = path.join(paths.batchDir, `turn_${pad(t.n)}.txt`);
        const answers = fs.existsSync(file) ? answerFiles(t.n) : [];
        if (!answers.length) throw new Error(`chat ${epoch} cannot be put together again, turn ${t.n} or its answer is gone from ${paths.batchDir}; pass --new-chat`);
        return { prompt: fs.readFileSync(file, 'utf-8'), answer: answers.map(f => fs.readFileSync(f, 'utf-8')).join('\n') };
    });
}

/**
 * The next turn of `kind` ('next' or 'fix') as it would be sent, with nothing
 * written. Null when there is nothing to send.
 */
function composeTurn(kind, { size, from, newChat = false, sameChat = false, withBook = true, toFile = false } = {}) {
    // A size once given is the book's from then on, for that kind of turn.
    settings.size = Number(size) || session.sizes?.[kind] || settings.size;
    const promptLang = config.translation.promptLang;
    const glossary = fs.existsSync(paths.glossary) ? JSON.parse(fs.readFileSync(paths.glossary, 'utf-8')) : [];
    const passport = loadPassport(paths.passport);
    if (!isEmptyPassport(passport)) passport.notes = placeNotes(passport.notes, chunks);

    // A chat that has written its summary is done with: the next turn opens a
    // new chat. Every new chat takes the latest summary there is.
    const closed = Boolean(readSummary(session.epoch));
    if (sameChat) {
        if (newChat) die('--same-chat and --new-chat ask for opposite things: pass one.');
        if (!session.epoch) die('No chat yet to go on in: the first turn opens one.');
        if (closed) die(`Chat ${session.epoch} has written its summary: it is closed. Remove ${summaryFile(session.epoch)} to go on in it.`);
    }
    const summary = latestSummary(session.epoch);
    const input = {
        chunks, glossary, passport, promptLang,
        prompts: getPrompts(promptLang),
        targetLang: state.data.metadata?.targetLanguage || config.translation.targetLanguage,
        session, settings,
        newChat: newChat || closed, sameChat, withBook,
        answerFile: toFile ? answerFileName : undefined,
        decisions: summary?.text,
    };
    const built = kind === 'fix'
        ? buildFixTurn(input)
        : buildTurn({ ...input, from: from ? Number(from) : undefined });
    return built && { ...built, closed, summary };
}

/** Build the next turn and record it in the session. Null when there is nothing to send. */
function buildNextTurn(kind, { summaryNote = true, ...opts } = {}) {
    const built = composeTurn(kind, opts);
    if (!built) return null;
    const { turn, text, closed, summary } = built;
    fs.mkdirSync(paths.batchDir, { recursive: true });
    const file = path.join(paths.batchDir, `turn_${pad(turn.n)}.txt`);
    fs.writeFileSync(file, text);
    session = opts.size ? { ...built.session, sizes: { ...built.session.sizes, [kind]: Number(opts.size) } } : built.session;
    writeSession(session);

    console.log(`Turn ${turn.n}${turn.kind === 'fix' ? ' (fixes)' : ''}: chunks ${compressRange(turn.chunks)}${turn.redo.length ? ` (again: ${compressRange(turn.redo)})` : ''}, ~${turn.tokens} tokens.`);
    if (turn.style && !turn.newChat) console.log(`It tells the chat what changed in the passport: ${Object.keys(turn.style).length} item(s).`);
    if (turn.kind === 'fix') {
        const left = queuedChunks().filter(id => !turn.chunks.includes(id));
        if (left.length) console.log(`Advice waits on ${left.length} more chunk(s) for the next fix turn: ${compressRange(left)}.`);
    }
    if (turn.newChat && closed) console.log(`Chat ${turn.epoch - 1} wrote its summary: it is closed.`);
    if (turn.newChat && turn.epoch > 1 && (summary || summaryNote)) {
        console.log(summary ? `The new chat opens with the summary of chat ${summary.n}.`
            : 'No summary of decisions to open the new chat with (see `summary`).');
    }
    return { turn, text, file };
}

/** Check an answer, write the accepted chunks into the project, and report. */
function importTurn(turn, files, chatTokensNow) {
    const answer = files.map(f => fs.readFileSync(f, 'utf-8')).join('\n');
    let result;
    try {
        result = importAnswer({ chunks, session, answer, turnNumber: turn.n, chatTokens: chatTokensNow });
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
    return report;
}

if (command === 'next' || command === 'fix') {
    const last = session.turns.at(-1);
    if (last && !last.importedAt) {
        if (!flag('force')) {
            die(`Turn ${last.n} has no answer imported yet. Import it, or rebuild it with --force.`);
        }
        takeBack();
    }
    const built = buildNextTurn(command, {
        size: option('size'), from: option('from'), newChat: flag('new-chat'), sameChat: flag('same-chat'),
        toFile: flag('file') || Boolean(config.batch.answerToFile),
    });
    if (!built) {
        console.log(command === 'fix'
            ? 'Nothing to fix: no chunk has advice queued. Accept findings on the review page first.'
            : 'Nothing left to send: every chunk has a translation.');
        process.exit(0);
    }
    const { turn, file } = built;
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
        files = answerFiles(turn.n);
        if (!files.length) die(`No answer for turn ${turn.n}: save it as ${path.join(paths.batchDir, `answer_${pad(turn.n)}.txt`)}.`);
    }
    importTurn(turn, files, chatTokens);
}

const dryRun = flag('dry-run');
const runKind = command === 'run' && flag('fix') ? 'fix' : 'next';
// Fixes by API open a new chat without the book: see buildFixTurn.
const withBook = !(byApi && runKind === 'fix');
if (command === 'run' && dryRun) {
    // A turn without its answer would be built again, so it does not count.
    session = dropUnansweredTurn(session);
    const turn = composeTurn(runKind, { size: option('size'), newChat: flag('new-chat') || changesAgent(), sameChat: flag('same-chat'), withBook })?.turn;
    const leaving = session.epoch;
    // As the run below decides it.
    const asksSummary = turn?.newChat && leaving >= 1 && !flag('no-summary') && !readSummary(leaving)
        && (byApi || Boolean(session.conversations?.[leaving]));
    // By API the chat goes again with every request; an agent holds it.
    const chat = byApi ? session.epochTokens : 0;
    console.log(JSON.stringify(turn ? {
        chunks: compressRange(turn.chunks), epoch: turn.epoch, newChat: turn.newChat,
        // A new chat opens with the book translated before these chunks.
        seeded: turn.newChat && !turn.bookless && chunks.some((c, i) => c.translation && i + 1 < Math.max(...turn.chunks) && !turn.chunks.includes(i + 1)),
        chat: turn.newChat ? 0 : chat,
        sends: turn.tokens + (turn.newChat ? 0 : chat),
        summary: asksSummary ? { epoch: leaving, sends: chat + countTokens(getPrompts(config.translation.promptLang).batch.summary()) } : null,
    } : { chunks: null }));
}

if (command === 'run' && !dryRun) {
    const kind = runKind;
    const maxTurns = Number(option('turns')) || Infinity;
    const size = option('size');
    let newChat = flag('new-chat');
    let sameChat = flag('same-chat');
    const noSummary = flag('no-summary');
    const conversations = () => session.conversations || {};
    const send = async (text, epoch, what, by = sending) => {
        try {
            return await sendChat([text], {
                ...by, stage: kind === 'fix' ? 'chat_fix' : 'chat_batch',
                ...(byApi ? { history: chatHistory(epoch) } : { conversation: conversations()[epoch] }),
                log: (line) => console.log(line),
            });
        } catch (e) {
            die(`${byApi ? 'API' : by.agent}, ${what}: ${e.message}.`);
        }
    };
    // Can this carrier go on with that chat? By API always — the files are the
    // chat; an agent only where it holds the conversation.
    const canContinue = (epoch) => byApi || Boolean(conversations()[epoch]);
    if (byApi) console.log(`By API: ${chatModel(sending)}; a chat of up to ${Math.round(settings.epochTokens / 1000)}k tokens.`);

    const last = session.turns.at(-1);
    if (last && !last.importedAt) {
        if (!flag('force')) die(`Turn ${last.n} has no answer imported yet. Import it, or pass --force to build it again and send it.`);
        takeBack();
    }

    // Taking a turn back may have gone back to a chat before this one.
    if (changesAgent()) {
        if (sameChat) die(`Chat ${session.epoch} is held by ${holder(session.epoch)}, and ${sending.agent} cannot go on in it.`);
        console.log(`Chat ${session.epoch} is held by ${holder(session.epoch)}: ${sending.agent} opens a new one.`);
        newChat = true;
    }

    for (let sent = 0; sent < maxTurns; sent++) {
        // Without a summary only when told so: otherwise the chat is asked for one below.
        let built = buildNextTurn(kind, { size, newChat, sameChat, withBook, summaryNote: noSummary });
        newChat = false;
        sameChat = false;
        if (!built) {
            console.log(kind === 'fix' ? 'Nothing more to fix.' : 'Every chunk has a translation.');
            break;
        }

        // The chat is about to be left: ask it for its decisions first, while it
        // still has them, and build the turn again to open the new one with them.
        const leaving = built.turn.epoch - 1;
        if (built.turn.newChat && leaving >= 1 && !readSummary(leaving)) {
            if (canContinue(leaving) && !noSummary) {
                session = dropUnansweredTurn(session);
                writeSession(session);
                console.log(`Leaving chat ${leaving}: asking it for the summary of its decisions first.`);
                const { turns } = await send(getPrompts(config.translation.promptLang).batch.summary(), leaving, 'summary of decisions ' +
                    '(to go on without one, pass --no-summary)',
                    // The agent that holds the chat; a model named for another is not its.
                    byApi || holder(leaving) === sending.agent ? sending : { via: 'cli', agent: holder(leaving) });
                fs.writeFileSync(summaryFile(leaving), turns[0].response.trim() + '\n');
                console.log(`${summaryFile(leaving)} saved — ${describeUsage(turns[0].usage)}.`);
                built = buildNextTurn(kind, { size, withBook });
            } else if (!noSummary) {
                session = dropUnansweredTurn(session);
                writeSession(session);
                die(`Chat ${leaving} was not held by an agent, so it cannot be asked for its summary here. ` +
                    `Ask it by hand (\`summary\`) or with --via api, or pass --no-summary to open the new chat without one.`);
            }
        }

        const { turn } = built;
        if (!turn.newChat && !canContinue(turn.epoch)) {
            session = dropUnansweredTurn(session);
            writeSession(session);
            die(`Chat ${turn.epoch} holds turns that did not go through ${sending.agent}, which cannot continue it. ` +
                `Go on by hand or with --via api, or pass --new-chat to open one through ${sending.agent}.`);
        }
        console.log(`Sending turn ${turn.n} through ${viaName(sending.via, sending.agent)}${turn.newChat ? ` in a new chat (chat ${turn.epoch})` : `, chat ${turn.epoch}`}.`);
        const { turns, conversation: id } = await send(built.text, turn.epoch, `turn ${turn.n}`);
        const answerPath = path.join(paths.batchDir, `answer_${pad(turn.n)}.txt`);
        fs.writeFileSync(answerPath, turns[0].response);
        // A chat with a turn its agent never saw is no longer the agent's.
        const { [turn.epoch]: _, ...others } = conversations();
        session = {
            ...session,
            conversations: id ? { ...others, [turn.epoch]: id } : others,
            ...(id ? { agents: { ...session.agents, [turn.epoch]: sending.agent } } : {}),
            turns: session.turns.map(t => (t.n === turn.n ? { ...t, via: sending.via } : t)),
        };
        writeSession(session);
        console.log(`${answerPath} saved — ${describeUsage(turns[0].usage)}.`);
        if (turns[0].cut) console.log('The answer stopped at the output limit: what is whole in it is taken, the rest is asked for again.');
        // The chat's size after this turn, reasoning included — what a person
        // would read off the console for --chat-tokens. By API no reasoning
        // stays, and our own count is the size.
        const report = importTurn(session.turns.find(t => t.n === turn.n), [answerPath], byApi ? undefined : turns[0].context || undefined);
        // Asked again the same way it would most likely be refused again, for
        // as long as nobody is looking.
        if (!report.accepted.length) die(`Nothing of turn ${turn.n} was accepted: stopping here. The reasons are above.`);
    }
}
