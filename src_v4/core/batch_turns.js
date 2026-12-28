/**
 * Translation in batches, one chat carrying the book.
 *
 * A turn is many chunks in one message; the chat keeps what was translated
 * before, so a chunk is translated with the book behind it rather than alone.
 * Measured on Halting State (chunks 1–20, a blind judge): the same model with
 * the chat behind it lost half its consistency errors — address between
 * characters, recurring terms, references back. Strong models (Gemini 4
 * Hydrogen, Neon) translated fifteen chunks a turn with no shortening towards
 * the end; gemma-4-31b broke down in the same mode, so this is for strong models.
 *
 * A turn of fixes (buildFixTurn) sends chunks with advice queued on them — the
 * whole-book review's accepted findings — back to the chat to be corrected.
 *
 * The turn is the unit, and who carries it is not this module's business: a
 * person pasting into a web console, a CLI agent, an API. Building a turn and
 * checking its answer are the same for all of them.
 *
 * A session lives in projects/<book>/batch.json:
 *   epoch        the chat in use; a new one opens when the estimate passes
 *                config.batch.epochTokens, seeded with the book translated so far;
 *                one opened for fixes by API is not (the turn's `bookless`)
 *   epochTokens  turns and answers imported in this chat, as counted here
 *   cursor       the last chunk sent as new work
 *   turns        every turn built, with what came of it
 *   redo         chunks whose answer was refused, to be asked for again
 *
 * The glossary reaches a chat in one of two ways, settled when the chat opens
 * and kept to its end: the hints each chunk needs, beside the chunk; or, with
 * settings.wholeGlossary, all of it at the head of the chat and one short
 * reminder a turn (see wholeGlossary in cheat_sheet.js). `listed` on a turn is
 * what it gave of the whole glossary, so a later one can give what changed.
 * `style` is the same for the book's half of the passport, whichever way the
 * glossary goes.
 */
import { cheatSheet, contradictedNames, wholeGlossary } from './cheat_sheet.js';
import { resolveLinks } from './glossary_links.js';
import { buildBookStyle, buildBatchChunkStyle, bookStyleChanges, bookStyleTold } from './passport.js';
import { countTokens } from './tokenizer.js';
import { fingerprint } from './book_call.js';
import { adviceForChunk } from './translation_review.js';

export function emptySession() {
    return { version: 1, epoch: 0, epochTokens: 0, cursor: 0, turns: [], redo: [] };
}

/** "3, 5–7, 9" for [3, 5, 6, 7, 9]. */
export function compressRange(ids) {
    const sorted = [...new Set(ids)].sort((a, b) => a - b);
    const parts = [];
    for (let i = 0; i < sorted.length; i++) {
        let j = i;
        while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
        parts.push(j > i ? `${sorted[i]}–${sorted[j]}` : String(sorted[i]));
        i = j;
    }
    return parts.join(', ');
}

const originalsPrint = (chunks, ids) => fingerprint(...ids.map(id => chunks[id - 1].original));

// Russian runs longer than the English it comes from; the estimate only decides
// when to open a new chat, so it need not be exact.
const ANSWER_PER_SOURCE_TOKEN = 1.3;

// A fix keeping less of the old text than this has rewritten the chunk.
const REWRITTEN = 0.6;

const answeredInChat =session => session.turns.filter(t => t.importedAt && t.epoch === session.epoch).length;

/**
 * The reasoning a turn leaves in the chat: measured for this chat once the
 * console's count was reported, the configured figure until then. By API none
 * is sent back, whoever measured the chat before.
 */
export function thinkingPerTurn(session, settings) {
    if (settings.noReasoning) return 0;
    return session.chatReport?.epoch === session.epoch ? session.chatReport.thinkingPerTurn : (settings.thinkingPerTurn ?? 0);
}

/**
 * The console's own count of the current chat, as a person read it off:
 * whatever it holds beyond the turns and answers counted here is reasoning,
 * spread over the turns answered in this chat.
 */
export function reportChat(session, chatTokens) {
    const answered = answeredInChat(session);
    return {
        ...session,
        chatReport: {
            epoch: session.epoch,
            chatTokens,
            thinkingPerTurn: Math.max(0, Math.round((chatTokens - session.epochTokens) / Math.max(answered, 1))),
        },
    };
}

/** How big the chat is now: turns and answers as counted here, plus their reasoning. */
export function chatEstimate(session, settings) {
    return session.epochTokens + answeredInChat(session) * thinkingPerTurn(session, settings);
}

const sourceOf = (chunk) => chunk.tokens || countTokens(chunk.original);

/** As many of `ids`, in order, as one answer can hold (settings.maxSourceTokens); at least one. */
function fitAnswer(ids, chunks, settings) {
    if (!settings.maxSourceTokens) return ids;
    let total = 0;
    const end = ids.findIndex((id, i) => (total += sourceOf(chunks[id - 1])) > settings.maxSourceTokens && i > 0);
    return end === -1 ? ids : ids.slice(0, end);
}

/** What the current chat was given of the whole glossary (original → print of its line), or null. */
function listedInChat(session) {
    const lists = session.turns.filter(t => t.epoch === session.epoch && t.listed).map(t => t.listed);
    return lists.length ? Object.assign({}, ...lists) : null;
}

/** A glossary larger than this share of the chat is left to the hints. */
const GLOSSARY_SHARE = 0.25;

/**
 * How the glossary goes with a turn, for a chat that goes on and for one it
 * would open.
 *
 * @param {Array<number>} ids  the turn's chunks
 * @returns {{perChunk: (original: string) => string, given: (opens: boolean, bookless?: boolean) =>
 *   {whole: boolean, head: string, turn: string, listed?: object}}}
 *   `whole` — the chat holds the whole glossary; `head` — it, for a new chat;
 *   `turn` — what stands before the turn's chunks: changed lines and the reminder
 */
function glossaryFor({ glossary, chunks, ids, session, settings, words }) {
    const { prime } = resolveLinks(glossary);
    const contradicted = contradictedNames(glossary, prime);
    const prints = lines => Object.fromEntries([...lines].map(([original, line]) => [original, fingerprint(line)]));
    const reminder = () => words.reminder(cheatSheet(ids.map(id => chunks[id - 1].original).join('\n'), glossary, contradicted, prime, { brief: true }));
    return {
        perChunk: original => `\n<ctx>${cheatSheet(original, glossary, contradicted, prime)}</ctx>`,
        given(opens, bookless = false) {
            const listed = opens ? null : listedInChat(session);
            if (opens ? bookless || !settings.wholeGlossary : !listed) return { whole: false, head: '', turn: '' };
            const lines = wholeGlossary(glossary, contradicted, prime);
            if (opens) {
                const text = [...lines.values()].join('\n');
                if (!text || countTokens(text) > settings.epochTokens * GLOSSARY_SHARE) return { whole: false, head: '', turn: '' };
                return { whole: true, head: words.glossary(text), turn: reminder(), listed: prints(lines) };
            }
            const changed = new Map([...lines].filter(([original, line]) => listed[original] !== fingerprint(line)));
            return {
                whole: true, head: '',
                turn: (changed.size ? words.glossary([...changed.values()].join('\n')) + '\n\n' : '') + reminder(),
                ...(changed.size ? { listed: prints(changed) } : {}),
            };
        },
    };
}

/**
 * The book's half of the passport, for a chat that goes on and for one it would
 * open: `turn` — what changed since the chat was told; `style` — what to record
 * on the turn. A chat opened before turns recorded it is left as it was.
 */
function styleFor({ passport, promptLang, session, words }) {
    return (opens) => {
        if (opens) return { turn: '', style: bookStyleTold(passport, promptLang) };
        const told = session.turns.filter(t => t.epoch === session.epoch && t.style).map(t => t.style);
        const changes = told.length ? bookStyleChanges(Object.assign({}, ...told), passport, promptLang) : null;
        return changes ? { turn: words.bookStyle(changes.text), style: changes.told } : { turn: '' };
    };
}

function renderReason(reason, words) {
    const r = words.reasons[reason.code];
    return typeof r === 'function' ? r(reason.other) : r;
}

/**
 * The next turn: chunks refused last time first, then new ones in book order,
 * up to `size`. Returns null when there is nothing left to send.
 *
 * Pure: it reads the session and returns what to record, so a turn that is
 * built and thrown away changes nothing.
 *
 * @param {object} p
 * @param {Array} p.chunks       the project's chunks
 * @param {Array} p.glossary
 * @param {object} p.passport    with notes already placed (placeNotes)
 * @param {object} p.prompts     getPrompts(promptLang)
 * @param {string} p.promptLang
 * @param {string} p.targetLang
 * @param {object} p.session
 * @param {{size: number, epochTokens: number, seedTokens: number, wholeGlossary?: boolean}} p.settings
 * @param {number} [p.from]      start new work at this chunk (1-based)
 * @param {boolean} [p.newChat]  open a new chat whatever the estimate
 * @param {boolean} [p.sameChat] go on in the current chat whatever the estimate
 * @param {(n: number) => string} [p.answerFile]  ask for the answer as this file
 * @param {string} [p.decisions]  the summary of decisions the last chat wrote,
 *   for the head of a new one
 * @returns {{turn: object, text: string, session: object}|null}
 */
export function buildTurn({ chunks, glossary, passport, prompts, promptLang, targetLang, session, settings, from, newChat = false, sameChat = false, answerFile, decisions }) {
    const words = prompts.batch;
    let redo = session.redo.filter(r => chunks[r.id - 1] && !chunks[r.id - 1].translation).slice(0, settings.size);
    const cursor = from ? from - 1 : session.cursor;
    let fresh = [];
    for (let id = cursor + 1; id <= chunks.length && redo.length + fresh.length < settings.size; id++) {
        if (!chunks[id - 1].translation) fresh.push(id);
    }
    const ids = fitAnswer([...redo.map(r => r.id), ...fresh], chunks, settings);
    if (!ids.length) return null;
    redo = redo.filter(r => ids.includes(r.id));
    fresh = fresh.filter(id => ids.includes(id));

    const terms = glossaryFor({ glossary, chunks, ids, session, settings, words });
    const styleGiven = styleFor({ passport, promptLang, session, words });
    const bodyWith = ({ whole, turn }, { turn: styleTurn }) => [styleTurn, turn].filter(Boolean).map(x => x + '\n\n').join('') + ids.map(id => {
        const chunk = chunks[id - 1];
        const style = buildBatchChunkStyle(passport, id - 1, promptLang, chunk.original);
        return `<chunk id="${id}">` + (whole ? '' : terms.perChunk(chunk.original)) + (style ? `\n<style>${style}</style>` : '')
            + `\n<txt>${chunk.original}</txt>\n</chunk>`;
    }).join('\n\n');
    let given = terms.given(false);
    let style = styleGiven(false);
    let body = bodyWith(given, style);
    const fileName = answerFile ? answerFile(session.turns.length + 1) : null;
    const ask = (redo.length ? words.redo(redo.map(r => `${r.id} — ${renderReason(r.reason, words)}`)) + '\n\n' : '')
        + words.ask(compressRange(ids))
        + (fileName ? '\n' + words.toFile(fileName) : '');

    const sourceTokens = ids.reduce((s, id) => s + (chunks[id - 1].tokens || countTokens(chunks[id - 1].original)), 0);
    const opensChat = opensNewChat({
        session, settings, sameChat, text: body + ask, sourceTokens,
        // A chat opened for fixes alone has no book for a translation to go on from.
        newChat: newChat || (!sameChat && isBookless(session)),
    });
    if (opensChat) {
        given = terms.given(true);
        style = styleGiven(true);
        body = bodyWith(given, style);
    }
    const head = opensChat
        ? chatHead({ chunks, passport, promptLang, words, targetLang, settings, decisions, glossary: given.head, upTo: Math.min(...ids) - 1 }) : '';
    return recordTurn({
        session, chunks, ids, opensChat, text: head + body + '\n\n' + ask,
        turn: { redo: redo.map(r => r.id), ...(given.listed ? { listed: given.listed } : {}), ...(style.style ? { style: style.style } : {}), ...(fileName ? { answerFile: fileName } : {}) },
        cursor: Math.max(cursor, ...fresh, 0),
    });
}

/**
 * What a new chat opens with: the instructions, the book's style, the decisions
 * the last chat summed up, and the book translated so far, original then
 * translation, chunk by chunk — the old chat's history without its reasoning
 * and the per-chunk hints. As much as fits the budget, the latest first, ending
 * at `upTo`; what falls off the beginning is what the decisions stand in for.
 * On Halting State the new chat drifted from the old one's address and terms,
 * which lived in turns no longer there. Chunks in `skip` are the turn's own and
 * come in its body instead. `glossary` is the whole of it, for a chat that
 * is to hold it.
 */
function chatHead({ chunks, passport, promptLang, words, targetLang, settings, decisions, glossary, upTo, skip = new Set() }) {
    const bookStyle = buildBookStyle(passport, promptLang);
    const seed = [];
    let budget = settings.seedTokens;
    for (let id = upTo; id >= 1; id--) {
        const c = chunks[id - 1];
        if (!c.translation || skip.has(id)) continue;
        const cost = (c.tokens || countTokens(c.original)) + (c.translationTokens || countTokens(c.translation));
        if (cost > budget) break;
        budget -= cost;
        seed.unshift(id);
    }
    const previous = seed.map(id => `<chunk id="${id}">\n<txt>${chunks[id - 1].original}</txt>\n`
        + `<translate>${chunks[id - 1].translation}</translate>\n</chunk>`).join('\n\n');
    const summary = String(decisions || '').trim();
    return [words.system(targetLang, Boolean(glossary)), bookStyle && words.bookStyle(bookStyle), glossary, summary && words.decisions(summary),
        previous && words.previous(previous)]
        .filter(Boolean).join('\n\n') + '\n\n';
}

function recordTurn({ session, chunks, ids, opensChat, text, turn: extra, cursor = session.cursor }) {
    const epoch = opensChat ? session.epoch + 1 : session.epoch;
    const turn = {
        n: session.turns.length + 1,
        epoch,
        newChat: opensChat,
        chunks: ids,
        ...extra,
        tokens: countTokens(text),
        fingerprint: originalsPrint(chunks, ids),
        createdAt: new Date().toISOString(),
        // What the session was before this turn, so a turn rebuilt before its
        // answer came back can be taken back without a trace.
        before: { epoch: session.epoch, epochTokens: session.epochTokens, cursor: session.cursor },
    };
    const next = {
        ...session,
        epoch,
        epochTokens: opensChat ? 0 : session.epochTokens,
        cursor,
        turns: [...session.turns, turn],
    };
    return { turn, text, session: next };
}

// A person who sees the console's own count may know better than the estimate
// that the chat still has room: sameChat, then, and the overflow is theirs.
const opensNewChat = ({ session, settings, newChat, sameChat, text, sourceTokens }) => newChat || session.epoch === 0
    || (!sameChat && chatEstimate(session, settings) + countTokens(text) + sourceTokens * ANSWER_PER_SOURCE_TOKEN
        + thinkingPerTurn(session, settings) > settings.epochTokens);

/** Whether the chat in use was opened without the book, for fixes alone. */
const isBookless = session => Boolean(session.turns.find(t => t.epoch === session.epoch && t.newChat)?.bookless);

const queued = chunk => (chunk?.advice || []).filter(a => String(a?.advice || '').trim());

/**
 * A turn of fixes: chunks with advice queued on them — accepted findings of the
 * whole-book review, or advice a person wrote — sent with their translation as
 * it is and the advice, to be given back corrected. Chunks whose fix was refused
 * last time come first, then the rest in book order, up to `size`.
 *
 * In the chat that translated them the fix is made with the book around it;
 * a new chat, when one is due, is seeded with the book up to the last chunk
 * being fixed — unless `withBook` is false. By API the whole chat is paid for
 * again with every turn, and a fix carries its own original, translation, hints
 * and advice: the book around it cost ten times the fix itself.
 *
 * Returns null when no chunk has advice queued.
 */
export function buildFixTurn({ chunks, glossary, passport, prompts, promptLang, targetLang, session, settings, newChat = false, sameChat = false, withBook = true, answerFile, decisions }) {
    const words = prompts.batch;
    const waiting = chunks.map((_, i) => i + 1).filter(id => chunks[id - 1].translation && queued(chunks[id - 1]).length);
    if (!waiting.length) return null;
    const lastFix = session.turns.findLast(t => t.kind === 'fix' && t.result);
    // A chunk edited by hand since is sent again as it now is, with no reproach.
    const again = (lastFix?.result.refused || []).filter(r => waiting.includes(r.id) && r.reason.code !== 'edited');
    const ids = fitAnswer([...again.map(r => r.id), ...waiting.filter(id => !again.some(r => r.id === id))].slice(0, settings.size), chunks, settings);
    const redo = again.filter(r => ids.includes(r.id));

    const terms = glossaryFor({ glossary, chunks, ids, session, settings, words });
    const styleGiven = styleFor({ passport, promptLang, session, words });
    const fixes = {};
    const bodyWith = ({ whole, turn }, { turn: styleTurn }) => [styleTurn, turn].filter(Boolean).map(x => x + '\n\n').join('') + ids.map(id => {
        const chunk = chunks[id - 1];
        const items = queued(chunk);
        fixes[id] = {
            keys: items.map(a => a.key).filter(Boolean),
            advice: adviceForChunk(items),
            basis: fingerprint(chunk.translation),
        };
        // The quote says where: advice alone may not find its place in a long chunk.
        const advice = items.map(a => (a.quote ? `«${a.quote}» — ` : '') + String(a.advice).trim());
        const style = buildBatchChunkStyle(passport, id - 1, promptLang, chunk.original);
        return `<chunk id="${id}">` + (whole ? '' : terms.perChunk(chunk.original)) + (style ? `\n<style>${style}</style>` : '')
            + `\n<txt>${chunk.original}</txt>\n<translate>${chunk.translation}</translate>`
            + `\n<advice>\n${advice.length > 1 ? advice.map((a, i) => `${i + 1}. ${a}`).join('\n') : advice[0]}\n</advice>\n</chunk>`;
    }).join('\n\n');
    let given = terms.given(false);
    let style = styleGiven(false);
    let body = bodyWith(given, style);
    const fileName = answerFile ? answerFile(session.turns.length + 1) : null;
    const ask = (redo.length ? words.fixRedo(redo.map(r => `${r.id} — ${renderReason(r.reason, words)}`)) + '\n\n' : '')
        + words.fix(compressRange(ids))
        + (fileName ? '\n' + words.toFile(fileName) : '');

    const sourceTokens = ids.reduce((s, id) => s + (chunks[id - 1].tokens || countTokens(chunks[id - 1].original)), 0);
    const opensChat = opensNewChat({ session, settings, newChat, sameChat, text: body + ask, sourceTokens });
    if (opensChat) {
        given = terms.given(true, !withBook);
        style = styleGiven(true);
        body = bodyWith(given, style);
    }
    const head = opensChat
        ? chatHead({ chunks, passport, promptLang, words, targetLang, settings, decisions, glossary: given.head, upTo: withBook ? Math.max(...ids) : 0, skip: new Set(ids) }) : '';
    return recordTurn({
        session, chunks, ids, opensChat, text: head + body + '\n\n' + ask,
        turn: { kind: 'fix', redo: redo.map(r => r.id), fixes, ...(given.listed ? { listed: given.listed } : {}), ...(style.style ? { style: style.style } : {}), ...(opensChat && !withBook ? { bookless: true } : {}), ...(fileName ? { answerFile: fileName } : {}) },
    });
}

/** Undo the last turn if no answer was imported for it. */
export function dropUnansweredTurn(session) {
    const last = session.turns.at(-1);
    if (!last || last.importedAt) return session;
    return { ...session, ...last.before, turns: session.turns.slice(0, -1) };
}

/**
 * Pull `<translate id="N">` blocks out of an answer, which may be several
 * pieces glued together: a console that pauses cuts a turn anywhere, and the
 * continuation may repeat the chunk it was cut in. The later copy wins — it is
 * the finished one.
 */
export function parseAnswer(text) {
    const found = new Map();
    const duplicates = [];
    // The body may not run over another opening tag: a cut-off chunk leaves an
    // unclosed tag, and its body would otherwise swallow the continuation.
    for (const m of String(text).matchAll(/<translate\s+id="(\d+)"\s*>((?:(?!<translate\b)[\s\S])*?)<\/translate>/g)) {
        const id = Number(m[1]);
        const body = m[2].replace(/^\n+|\s+$/g, '');
        if (found.has(id)) duplicates.push({ id, before: found.get(id).length, after: body.length });
        found.set(id, body);
    }
    const opened = [...String(text).matchAll(/<translate\s+id="(\d+)"\s*>/g)].map(m => Number(m[1]));
    const unclosed = [...new Set(opened.filter(id => !found.has(id)))];
    // What the model says it fixed on rereading; the later one wins, as above.
    const comments = new Map();
    for (const m of String(text).matchAll(/<comment\s+id="(\d+)"\s*>((?:(?!<comment\b)[\s\S])*?)<\/comment>/g)) {
        const said = m[2].trim();
        if (said) comments.set(Number(m[1]), said);
    }
    return { found, duplicates, unclosed, comments };
}

const paragraphs = text => String(text).split('\n').filter(line => line.trim());

/**
 * Markdown emphasis the model added: `*Scotsman*`. A book has no place for it,
 * so it goes — unless the original itself has asterisks, which may be meant.
 */
export function stripMarkdown(original, translation) {
    if (String(original).includes('*')) return { text: translation, stripped: 0 };
    let stripped = 0;
    const text = translation.replace(/(\*{1,2})([^*\n]+?)\1/g, (_, __, inner) => { stripped++; return inner; });
    return { text, stripped };
}

/**
 * The original ends with a short unpunctuated line — a chapter heading, as a
 * rule, since the cut falls just before the next chapter's text — and the
 * translation's last line is long: the heading was dropped or swallowed.
 */
export function lostLastLine(original, translation) {
    const last = paragraphs(original).at(-1)?.trim() || '';
    if (!last || last.length > 100 || /[.!?…»"”)\]]$/.test(last)) return false;
    const tail = paragraphs(translation).at(-1)?.trim() || '';
    return tail.length > Math.max(3 * last.length, last.length + 150);
}

/**
 * Words left in the original's language: lowercase Latin after a Cyrillic word,
 * and words mixing both scripts. A capital may be a name, and several Latin
 * words together a quotation; those are left alone. Letters with diacritics
 * count: "pamięci" and "głos" stood in a draft unnoticed while only a–z did.
 */
export function scriptAnomalies(translation) {
    const latin = [];
    for (const m of String(translation).matchAll(/(?<=\p{Script=Cyrillic}[,;:]?\s+)(\p{Script=Latin}[\p{Script=Latin}'’-]*\p{Script=Latin})(?!\p{L})(?![\s,:/.-]+\p{Script=Latin})/gu)) {
        if (m[1] === m[1].toLowerCase()) latin.push(m[1]);
    }
    const mixed = [...String(translation).matchAll(/\p{L}*(?:\p{Script=Cyrillic}[a-z]|[a-z]\p{Script=Cyrillic})\p{L}*/giu)].map(m => m[0]);
    return { latin: [...new Set(latin)], mixed: [...new Set(mixed)] };
}

function shingles(text, n = 6) {
    const words = String(text).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
    const set = new Set();
    for (let i = 0; i + n <= words.length; i++) set.add(words.slice(i, i + n).join(' '));
    return set;
}

function overlapOf(a, b) {
    if (!a.size || !b.size) return 0;
    let shared = 0;
    for (const s of a) if (b.has(s)) shared++;
    return shared / Math.min(a.size, b.size);
}

/** The share of the old text's runs the new one still has. */
function keptOf(old, now) {
    if (!old.size) return 1;
    let kept = 0;
    for (const s of old) if (now.has(s)) kept++;
    return kept / old.size;
}

/**
 * Pairs of chunks whose translations share a run of text — one chunk's
 * translation carried into another's. Of each pair the one further from its
 * original's length is the one holding text that is not its own.
 *
 * Text the originals share is not a duplicate: a book repeats itself — mail
 * headers, a refrain — and the translation rightly repeats it too.
 */
export function crossDuplicates(translations, originals, threshold = 0.3) {
    const sets = new Map([...translations].map(([id, t]) => [id, shingles(t)]));
    const sources = new Map([...originals].map(([id, t]) => [id, shingles(t)]));
    const ids = [...translations.keys()];
    const pairs = [];
    for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
            const overlap = overlapOf(sets.get(ids[i]), sets.get(ids[j]));
            if (overlap < threshold) continue;
            if (overlapOf(sources.get(ids[i]), sources.get(ids[j])) >= threshold / 2) continue;
            const off = id => Math.abs(translations.get(id).length / (originals.get(id).length || 1) - 1);
            const [culprit, other] = off(ids[i]) >= off(ids[j]) ? [ids[i], ids[j]] : [ids[j], ids[i]];
            pairs.push({ culprit, other, overlap });
        }
    }
    return pairs;
}

/**
 * Check an answer against its turn and work out what to write.
 *
 * Refused (asked for again in the next turn): missing, cut off, last line lost,
 * carrying another chunk's text. Accepted with a warning: paragraph count,
 * length, Latin in the Russian text. Markdown is removed.
 *
 * A fix turn passes the same checks, and is refused as well for a chunk edited
 * by hand since the turn was built; it is warned about when it changed nothing
 * or rewrote the chunk. Its advice leaves the queue, and the step is recorded
 * as the pipeline records its own fix, so the review sees the finding done.
 *
 * @returns {{updates: Map<number, object>, report: object, session: object}}
 *   updates — chunk index (0-based) → fields to merge into the chunk
 */
export function importAnswer({ chunks, session, answer, turnNumber, chatTokens }) {
    const turn = turnNumber ? session.turns.find(t => t.n === turnNumber) : session.turns.at(-1);
    if (!turn) throw new Error(turnNumber ? `No turn ${turnNumber}.` : 'No turn has been built yet.');
    if (originalsPrint(chunks, turn.chunks) !== turn.fingerprint) {
        throw new Error(`The chunks of turn ${turn.n} changed after it was built — the answer no longer belongs to them.`);
    }

    const { found, duplicates, unclosed, comments } = parseAnswer(answer);
    const inTurn = new Set(turn.chunks);
    const outside = [...found.keys()].filter(id => !inTurn.has(id));

    const cleaned = new Map();
    const stripped = new Map();
    for (const id of turn.chunks) {
        if (!found.has(id)) continue;
        const { text, stripped: n } = stripMarkdown(chunks[id - 1].original, found.get(id));
        cleaned.set(id, text);
        if (n) stripped.set(id, n);
    }

    const isFix = turn.kind === 'fix';
    const stepOf = isFix ? 'advice_fix' : 'batch';
    const ownStep = h => h.step === stepOf && h.turn === turn.n;
    // The translation a fix was made on, while the chunk still has it: once
    // this turn's fix is in, an answer imported again has nothing to compare to.
    const prior = id => (isFix && !(chunks[id - 1].history || []).some(ownStep) ? chunks[id - 1].translation : null);

    const blocked = new Map(); // id → reason
    for (const id of turn.chunks) {
        if (!found.has(id)) blocked.set(id, { code: unclosed.includes(id) ? 'cut' : 'missing' });
        else if (lostLastLine(chunks[id - 1].original, cleaned.get(id))) blocked.set(id, { code: 'lostLastLine' });
        // Edited by hand after the turn was built: the fix was made on a text
        // that is gone, and taking it would throw the edit away.
        else if (prior(id) != null && fingerprint(prior(id)) !== turn.fixes[id].basis) blocked.set(id, { code: 'edited' });
        // Taken as it is, a fix that changed nothing would close the findings
        // it was for. Unchanged with a word of why is a disagreement and stands.
        else if (prior(id) != null && cleaned.get(id) === prior(id) && !comments.has(id)) blocked.set(id, { code: 'unchanged' });
    }
    const originals = new Map([...cleaned.keys()].map(id => [id, chunks[id - 1].original]));
    const dupes = crossDuplicates(cleaned, originals);
    for (const d of dupes) if (!blocked.has(d.culprit)) blocked.set(d.culprit, { code: 'duplicate', other: d.other });

    const updates = new Map();
    const accepted = [];
    const stamp = new Date().toISOString();
    for (const id of turn.chunks) {
        if (blocked.has(id)) continue;
        const original = chunks[id - 1].original;
        const text = cleaned.get(id);
        const p = [paragraphs(original).length, paragraphs(text).length];
        const ratio = text.length / (original.length || 1);
        const { latin, mixed } = scriptAnomalies(text);
        const before = prior(id);
        // A fix is asked to change what the advice is about and leave the rest:
        // the share of the old text's runs still in place says whether it did.
        const kept = before != null ? keptOf(shingles(before), shingles(text)) : null;
        const warnings = [
            p[0] !== p[1] && { code: 'paragraphs', original: p[0], translation: p[1] },
            (ratio < 0.8 || ratio > 1.5) && { code: 'length', ratio: Number(ratio.toFixed(2)) },
            latin.length && { code: 'latin', words: latin },
            mixed.length && { code: 'mixedScript', words: mixed },
            stripped.has(id) && { code: 'markdownRemoved', count: stripped.get(id) },
            before != null && text === before && { code: 'unchanged' },
            kept != null && kept < REWRITTEN && { code: 'rewritten', kept: Number(kept.toFixed(2)) },
        ].filter(Boolean);
        accepted.push({ id, warnings, ratio });
        const fix = isFix ? turn.fixes[id] : null;
        const still = fix ? queued(chunks[id - 1]).filter(a => !(a.key ? fix.keys.includes(a.key) : fix.advice.includes(String(a.advice).trim()))) : [];
        updates.set(id - 1, {
            translation: text,
            translationTokens: countTokens(text),
            translation_status: 'success',
            // An answer imported again replaces this turn's own entry.
            history: [...(chunks[id - 1].history || []).filter(h => !ownStep(h)),
                {
                    step: stepOf, turn: turn.n, text,
                    // As the pipeline's own fix records it: the review takes a
                    // finding whose key is here, fixed after it, as dealt with.
                    ...(fix ? { advice: fix.advice, keys: fix.keys } : {}),
                    ...(comments.has(id) ? { translator_comment: comments.get(id) } : {}),
                    ...(warnings.length ? { warnings } : {}),
                    timestamp: stamp,
                }],
            // Advice queued after the turn was built waits for the next one.
            ...(fix ? { advice: still.length ? still : null } : {}),
        });
    }

    // A turn imported again (a continuation arrived after the first import)
    // replaces its own count, not adds to it.
    const answerTokens = countTokens(answer);
    const counted = turn.importedAt ? turn.tokens + (turn.answerTokens || 0) : 0;
    const sameEpoch = turn.epoch === session.epoch;
    const refused = [...blocked].map(([id, reason]) => ({ id, reason }));
    const resultTurn = {
        ...turn,
        importedAt: stamp,
        answerTokens,
        result: { accepted: accepted.map(a => a.id), refused },
    };
    const next = {
        ...session,
        epochTokens: sameEpoch ? session.epochTokens - counted + turn.tokens + answerTokens : session.epochTokens,
        turns: session.turns.map(t => (t.n === turn.n ? resultTurn : t)),
        // A refused fix keeps its advice queued, and the next fix turn asks again.
        redo: isFix ? session.redo : [...session.redo.filter(r => !inTurn.has(r.id)), ...refused],
    };
    return {
        updates,
        session: chatTokens && sameEpoch ? reportChat(next, chatTokens) : next,
        report: { turn: turn.n, accepted, refused, duplicates, outside, crossDuplicates: dupes },
    };
}
