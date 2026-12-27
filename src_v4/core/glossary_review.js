/**
 * Reviewing the glossary against the book it belongs to.
 *
 * Chunk by chunk, the glossary is built by consolidation in batches of thirty terms, and a batch sees
 * only its own terms plus 200 characters of context — never the book, never the
 * rest of the glossary. Measured on Halting State, that produces exactly the
 * defects you would predict: six separate entries each describing themselves as
 * "главный герой", one person split across "Mr. Reed" and "Jack Reed" with two
 * different dossiers, a sergeant called Sue in one entry and Liz in the next,
 * and a forensic accountant whose note reads «работает с книгами» — a literal
 * reading of "does the books". Those notes now go into the translation cheat
 * sheet, so a blind guess is repeated on every chunk that mentions the name.
 *
 * This module supplies the two halves that surround the one call which can fix
 * that: the evidence the model is given, and the contract every answer must pass
 * before it is allowed anywhere near the glossary.
 *
 * The contract exists because the model cannot be taken at its word. The
 * reviewer in this pipeline has been observed inventing a quote to justify a
 * complaint («was getting» rewritten as «is getting»), and a book model asked
 * about a well-known novel will happily answer from memory instead of reading.
 * Requiring a verbatim quote for every finding catches both: memory misquotes,
 * and reading does not.
 */

import { entryRegex, entryKey, entryFinder } from './text_stats.js';
import { locateQuote } from './quoted_spans.js';
import { resolveLinks, fullerForm } from './glossary_links.js';
import { sameStem } from './cheat_sheet.js';
import { MIN_CHUNKS } from './glossary_prep.js';
import { passportParts, namedPart, partChanges, partFinding, openChanges, partKey } from './glossary_passport.js';

/** Actions a finding may propose. Nothing is ever applied automatically. */
const ACTIONS = new Set(['edit', 'add', 'merge', 'remove', 'link', 'passport']);

function normalizeGender(value) {
    const s = String(value || '').trim().toLowerCase();
    if (['m', 'male', 'м', 'муж'].includes(s)) return 'm';
    if (['f', 'female', 'ж', 'жен'].includes(s)) return 'f';
    if (['n', 'neuter', 'с', 'ср'].includes(s)) return 'n';
    return null;
}

/**
 * Per-entry facts, counted rather than asked for.
 *
 * `occurrences` tells the model which entries are real, counted the way the
 * cheat sheet finds them (entryRegex). `exactCase` separates a proper noun from
 * the common word it collides with, for the entries matched in any case — terms;
 * a name is matched with its case, so the collision cannot happen to it.
 * Measured on Halting State: "NICE" (an organisation) fires 20 times of which 1
 * is the organisation, "M" fires 185 times of which 178 are the "m" in "I'm",
 * "Hell" fires 52 times of which 45 are the swear word. No amount of reading
 * tells the model that; counting does.
 */
export function glossaryEvidence(glossary, bookText) {
    return glossary.map(term => {
        const original = String(term.original || '').trim();
        const all = original ? (bookText.match(entryRegex({ original, type: term.type }, true)) || []) : [];
        const exact = all.filter(m => m === original).length;
        const row = {
            original,
            translation: String(term.translation || ''),
            type: term.type || undefined,
            gender: term.gender || undefined,
            notes: String(term.notes || '').slice(0, 200) || undefined,
            occurrences: all.length,
        };
        // Only worth the tokens when it says something: an entry that always
        // appears in its own case has nothing to report.
        if (term.type !== 'name' && all.length && exact !== all.length) row.exactCase = exact;
        // Settled by a person: shown, as the pattern the rest should follow,
        // and not to be changed — verifyFindings drops what would change it.
        if (term.checked) row.checked = true;
        return row;
    });
}

/**
 * Would deleting `entry` in favour of `survivor` leave text uncovered?
 *
 * Both are glossary entries, matched the way the cheat sheet matches them — a
 * name with its case — and the question is whether the survivor reaches
 * everywhere the doomed entry does.
 */
function losesCoverage(entry, survivor, bookText) {
    const text = String(bookText || '');
    if (!text) return false;
    const doomed = entryRegex(entry, true);
    const kept = entryRegex(survivor, true);
    const reach = String(survivor.original || '').length;
    let match;
    while ((match = doomed.exec(text)) !== null) {
        // Around the hit, wide enough for the survivor to be a longer form of it.
        const from = Math.max(0, match.index - reach);
        const window = text.slice(from, match.index + match[0].length + reach);
        if (!kept.test(window)) return true;
        kept.lastIndex = 0;
        if (match.index === doomed.lastIndex) doomed.lastIndex++;
    }
    return false;
}

/** Are a and b names, and forms of one name rather than one spelling twice? */
function isNameForm(glossary, a, b) {
    return glossary[a]?.type === 'name' && glossary[b]?.type === 'name'
        && fullerForm(glossary[a].original, glossary[b].original) !== null;
}

/**
 * The link two entries ask for: `a` becomes a clone of `b`.
 *
 * The direction is the model's, not the length of the names. "The fuller form
 * speaks for the person" was tried and is wrong exactly where it matters: on
 * Crystal Society the review said "Old Growth" — a former version of Growth —
 * duplicates "Growth", the character with 121 mentions and the real dossier,
 * and by length that made the main character a clone of its own past. Which
 * entry is the person's is a judgement about the book; the model made it, and
 * the person can still switch the prime on the group's card.
 *
 * A prime that is itself a clone is followed to the entry it speaks through,
 * and an entry that other forms already speak through is not made a clone:
 * that would make a chain.
 *
 * @returns {{clone: number, head: number} | {reason: 'badLink'|'linkedForms'}}
 */
function linkBetween(glossary, prime, a, b) {
    if (glossary[a]?.type !== 'name' || glossary[b]?.type !== 'name') return { reason: 'badLink' };
    const clone = a;
    const head = prime[b] ?? b;
    if (clone === head) return { reason: 'badLink' };
    // Linked to anyone already: the person has answered. A form that could
    // belong to two people ("Growth" beside Old Growth and New Growth) gets a
    // proposal for each, and taking one must retire the other rather than
    // offer to move the link.
    if (prime[clone] != null) return { reason: 'linkedForms' };
    if (prime.includes(clone)) return { reason: 'badLink' };
    return { clone, head };
}

/** Are entries a and b linked forms of one person — prime and clone, or two clones? */
function linked(prime, a, b) {
    const root = i => prime[i] ?? i;
    return root(a) === root(b) && (prime[a] != null || prime[b] != null);
}

const plain = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Does the new note only add to the one there is, taking nothing back? */
const onlyAdds = (now, proposed) => plain(proposed).includes(plain(now));

/**
 * Why a new entry is of no use to a book translated in a chat, or null.
 *
 * The chat holds the whole glossary and knows a word in any form, so a form of
 * a word already there tells it nothing ('knownForm'); and a word of one chunk
 * is translated once, which is why the preparation left it out ('once'). Unless
 * a name in the glossary is found inside it: "Sonia Thant" met once still needs
 * an entry when "Sonia" is somebody else's.
 */
function uselessInChat(entry, forms, glossary, texts) {
    if (glossary.some(t => (t.type === 'name') === (entry.type === 'name')
        && plain(t.translation) === plain(entry.translation) && sameStem(t.original, entry.original))) return 'knownForm';
    const spellings = [entry.original, ...forms].map(original => entryRegex({ original, type: entry.type }));
    if (texts.filter(text => spellings.some(re => re.test(text))).length >= MIN_CHUNKS) return null;
    return glossary.some(t => t.type === 'name' && String(t.original || '').trim() && entryRegex(t).test(entry.original)) ? null : 'once';
}

/**
 * Check every finding before it is shown to anyone.
 *
 * A finding survives only if it names an entry that exists, carries a quote that
 * is actually in the book, and proposes something that differs from what is
 * already there. Anything else is dropped — a partly invented answer degrades to
 * fewer findings rather than to wrong ones.
 *
 * Dropped findings are kept, with the check they failed, rather than merely
 * counted. Whether a model that misquotes is wrong about everything else, or
 * merely sloppy about attribution, is a question only accumulated runs can
 * answer, and the counts alone cannot be re-read later. They are returned
 * separately from the verified ones and travel in their own field, so nothing
 * unverified can reach the editor by accident.
 *
 * @param {Array} raw            the model's findings, as parsed
 * @param {Array} glossary       the glossary they refer to
 * @param {string} bookText      the joined source text
 * @param {{checkQuote?: boolean, respectChecked?: boolean, chatTexts?: string[]}} [options]
 *   `checkQuote: false` for proposals whose quote is from the translation, not
 *   the source; `respectChecked: false` for a source that outranks a person's
 *   earlier decision — the published translation of the series' earlier book;
 *   `chatTexts` — the chunks' originals, for a book translated in a chat that
 *   holds the whole glossary: what helps only chunk by chunk is dropped;
 *   `passport` — the passport the model was shown beside the glossary, whose
 *   notes and dossiers a finding may correct
 * @returns {{findings: Array, rejected: object, rejectedFindings: Array}}
 */
export function verifyFindings(raw, glossary, bookText, { checkQuote = true, respectChecked = true, chatTexts = null, passport = null } = {}) {
    const rejected = {
        malformed: 0,        // not an object, or an action we do not implement
        unknownEntry: 0,     // names a glossary entry that is not there
        badQuote: 0,         // the quote is not in the book
        absentOriginal: 0,   // proposes a surface form the book never uses
        unknownTarget: 0,    // merge into an entry that does not exist
        emptyFix: 0,         // nothing actually changes
        lossyMerge: 0,       // merging away an entry the survivor does not match
        linkedForms: 0,      // merging or linking forms already linked
        badLink: 0,          // a link that cannot be made: not names, or it would chain
        checked: 0,          // would change an entry a person has settled
        unknownPart: 0,      // names a note or a dossier that is not in the passport
        samePart: 0,         // a second correction of one note: each is the whole text
        // Only for a book translated in a chat:
        once: 0,             // adds a word found in one chunk
        knownForm: 0,        // adds a form of a word already there
        thinNote: 0,         // only fills out a note that is not wrong
    };
    const rejectedFindings = [];
    // Kept verbatim except for length: what the model actually wrote is the
    // evidence, so trimming it to a normalized shape would defeat the purpose.
    const drop = (reason, item) => {
        rejected[reason]++;
        rejectedFindings.push({
            reason,
            action: String(item?.action || '').slice(0, 20),
            entry: String(item?.entry || '').slice(0, 120),
            issue: String(item?.issue || '').slice(0, 40),
            problem: String(item?.problem || '').slice(0, 300),
            quote: String(item?.quote || '').slice(0, 600),
            fix: item?.fix && typeof item.fix === 'object' ? item.fix : undefined,
            mergeInto: item?.mergeInto ? String(item.mergeInto).slice(0, 120) : undefined,
            linkTo: item?.linkTo ? String(item.linkTo).slice(0, 120) : undefined,
            note: item?.note ?? undefined,
            character: item?.character ? String(item.character).slice(0, 120) : undefined,
        });
    };

    if (!Array.isArray(raw)) return { findings: [], rejected, rejectedFindings };

    const find = entryFinder(glossary);

    const { prime } = resolveLinks(glossary);
    const parts = passportParts(passport);
    const corrected = new Set();

    const findings = [];
    for (const item of raw) {
        if (!item || typeof item !== 'object') { drop('malformed', item); continue; }

        const action = String(item.action || 'edit').trim().toLowerCase();
        if (!ACTIONS.has(action)) { drop('malformed', item); continue; }

        const target = find(item.entry);
        if (action !== 'add' && action !== 'passport' && !target) { drop('unknownEntry', item); continue; }

        // The quote is the whole point of the contract, so it is checked before
        // anything else is considered.
        // Skipped for a proposal carried over from the translation review: its
        // quote is from the translation, and was checked against it there.
        if (checkQuote && locateQuote(bookText, item.quote).occurrences === 0) { drop('badQuote', item); continue; }

        if (action === 'passport') {
            const part = namedPart(parts, item);
            if (!part) { drop('unknownPart', item); continue; }
            // Taking the first would leave the second a correction of a text
            // that is gone.
            if (corrected.has(part)) { drop('samePart', item); continue; }
            const fix = partChanges(part, { text: item.fix?.text, gender: normalizeGender(item.fix?.gender) });
            if (!Object.keys(fix).length) { drop('emptyFix', item); continue; }
            corrected.add(part);
            findings.push({
                action, index: null, issue: 'passport', ...partFinding(part, fix),
                problem: String(item.problem || '').trim().slice(0, 300), quote: String(item.quote || '').trim(),
            });
            continue;
        }

        // An entry a person has settled — accepted a finding on it, rejected
        // one, or ticked it — is not reopened by the next review: a reworded
        // finding would slip past the dismissals, which match by text. What
        // only points at it (the entry kept by a merge, the prime of a link)
        // leaves it as it is and passes.
        const settled = (index) => respectChecked && Boolean(glossary[index]?.checked);
        if ((action === 'edit' || action === 'remove') && settled(target.index)) { drop('checked', item); continue; }

        const finding = {
            action,
            entry: target ? target.term.original : String(item.entry || '').trim(),
            index: target ? target.index : null,
            issue: String(item.issue || '').trim().slice(0, 40) || 'other',
            problem: String(item.problem || '').trim().slice(0, 300),
            quote: String(item.quote || '').trim(),
        };

        if (action === 'link' || action === 'merge') {
            const into = find(action === 'link' ? item.linkTo : item.mergeInto);
            if (!into || into.index === target.index) { drop('unknownTarget', item); continue; }
            // Already settled: the person linked the two forms, which keeps both
            // spellings findable and gives them one dossier — what a merge was
            // after, minus the lost spelling.
            if (linked(prime, target.index, into.index)) { drop('linkedForms', item); continue; }

            // Forms of one name are linked, whatever the model called it. A merge
            // of "Maria Johnson" into "Johnson" passes the coverage test below —
            // the surname is inside the full name — and deletes the entry with
            // the dossier; measured on Crystal Society, 24 of the review's 25
            // accepted merges were of this kind (8 of 24 on Morphotrophic). Recast here, the finding keeps
            // both spellings and asks for what the model actually meant.
            if (action === 'link' || isNameForm(glossary, target.index, into.index)) {
                const link = linkBetween(glossary, prime, target.index, into.index);
                if (link.reason) { drop(link.reason, item); continue; }
                // The clone's note becomes "= prime": that changes it.
                if (settled(link.clone)) { drop('checked', item); continue; }
                finding.action = 'link';
                finding.entry = glossary[link.clone].original;
                finding.index = link.clone;
                finding.linkTo = glossary[link.head].original;
                if (action === 'merge') finding.recast = 'merge';
                findings.push(finding);
                continue;
            }
            // A merge deletes an entry, and the cheat sheet matches entries as
            // whole words. "Flourisher" therefore does not match "Flourishers",
            // so merging the plural away leaves every passage that only uses the
            // plural with no note at all — measured on Morphotrophic, 4 chunks for
            // Flourishers and 72 for cytes, out of 169.
            //
            // The model reasons as a lexicographer, where listing a word twice is
            // untidy, and it is right about tidiness and wrong about consequences.
            // The prompt now tells it how entries are matched — before, it had no
            // way to know, and 23 merges across four books were dropped here — but
            // being told is not the same as complying. What it proposes is
            // checkable, so it is still checked. The article case passes the same test and survives it —
            // "exchange" does match inside "the exchange", so deleting the longer
            // entry costs nothing.
            if (settled(target.index)) { drop('checked', item); continue; }
            if (losesCoverage(target.term, into.term, bookText)) {
                drop('lossyMerge', item); continue;
            }
            finding.mergeInto = into.term.original;
            findings.push(finding);
            continue;
        }

        if (action === 'remove') {
            // Set by the clean-up, which removes a word whole (glossary_prune.js).
            if (Array.isArray(item.removeForms) && item.removeForms.length) finding.removeForms = item.removeForms.map(String);
            findings.push(finding);
            continue;
        }

        // --- edit and add both carry a partial entry ---
        const fix = {};
        const proposed = item.fix || {};

        const newOriginal = String(proposed.original || '').trim();
        if (newOriginal) {
            // A surface form the book never uses would sit in the glossary
            // firing on nothing — which is the defect the hygiene pass exists to
            // remove, not one to introduce.
            const newType = String(proposed.type || target?.term.type || '').trim().toLowerCase();
            if (!entryRegex({ original: newOriginal, type: newType }).test(bookText)) { drop('absentOriginal', item); continue; }
            fix.original = newOriginal;
        } else if (action === 'add') {
            drop('malformed', item); continue;
        }

        const translation = String(proposed.translation || '').trim();
        if (translation) fix.translation = translation;
        else if (action === 'add') { drop('malformed', item); continue; }

        const gender = normalizeGender(proposed.gender);
        if (gender) fix.gender = gender;
        const type = String(proposed.type || '').trim().toLowerCase();
        if (type === 'name' || type === 'term') fix.type = type;
        const notes = String(proposed.notes || '').trim();
        if (notes) fix.notes = notes.slice(0, 300);

        // A finding that proposes the values already stored is noise in the
        // editor: the row would be marked, and clicking it would change nothing.
        if (action === 'edit') {
            const current = target.term;
            const changes = Object.entries(fix).filter(([field, value]) =>
                String(current[field] || '').trim() !== String(value).trim());
            if (!changes.length) { drop('emptyFix', item); continue; }
            finding.fix = Object.fromEntries(changes);
            if (chatTexts && changes.length === 1 && finding.fix.notes
                && onlyAdds((glossary[prime[target.index]] || current).notes, finding.fix.notes)) { drop('thinNote', item); continue; }

            // A clone's gender and note are its prime's — the clone's own note
            // is the link, and writing a dossier over it would cut the link.
            // So that part of the proposal is addressed to the prime.
            const head = prime[target.index];
            if (head != null) {
                const moved = Object.entries(finding.fix).filter(([field, value]) =>
                    (field === 'notes' || field === 'gender')
                    && String(glossary[head][field] || '').trim() !== String(value).trim());
                for (const field of ['notes', 'gender']) delete finding.fix[field];
                if (moved.length) {
                    findings.push({ ...finding, entry: glossary[head].original, index: head, fix: Object.fromEntries(moved) });
                }
                if (!Object.keys(finding.fix).length) continue;
            }
        } else {
            if (inGlossary(find, glossary, fix)) { drop('emptyFix', item); continue; }
            if (chatTexts) {
                const forms = (Array.isArray(proposed.forms) ? proposed.forms : []).map(f => String(f || '').trim()).filter(Boolean);
                const reason = uselessInChat(fix, forms, glossary, chatTexts);
                if (reason) { drop(reason, item); continue; }
            }
            finding.fix = fix;
        }

        findings.push(finding);
    }

    for (const f of findings) {
        const about = f.action === 'add' ? f.fix : glossary[f.index];
        if (about?.type === 'name' && glossary.some(t => t.type !== 'name' && sameSpelling(t, about))) f.besideTerm = true;
    }

    return { findings, rejected, rejectedFindings };
}

const sameSpelling = (a, b) => String(a.original || '').trim().toLowerCase() === String(b.original || '').trim().toLowerCase();

/**
 * Is a proposed entry in the glossary already? Spelt just so, or in another
 * case and of the same type; one that does not say its type, in any case.
 */
function inGlossary(find, glossary, entry) {
    const found = find(entry?.original);
    if (!found) return false;
    if (!entry.type || String(found.term.original).trim() === String(entry.original).trim()) return true;
    return glossary.some(t => entryKey(t) === entryKey(entry));
}

/**
 * A merge recorded before merges of name forms became links, shown as the link.
 *
 * Reviews on disk still hold them — 24 on Crystal Society alone — and the
 * advice is as wrong as it was the day it was recorded. Recasting it on the way
 * to the screen fixes it without paying for a fresh review.
 */
function recastMerge(f, find, glossary) {
    if (f.action !== 'merge') return f;
    const a = find(f.entry);
    const b = find(f.mergeInto);
    if (!a || !b || !isNameForm(glossary, a.index, b.index)) return f;
    // The entry the merge would have deleted becomes the clone of the one it
    // kept: the same judgement, minus the lost spelling.
    return { ...f, action: 'link', linkTo: f.mergeInto, mergeInto: undefined, recast: 'merge' };
}

/**
 * A stable name for a finding, so a person's decision about it survives.
 *
 * Deliberately made of what the finding is *about* rather than where it sat:
 * "Hell should be deleted because it is junk" keeps the same name when the
 * review is run again, so an entry judged fine once does not have to be
 * defended every time. Two findings that agree on all three parts are near
 * duplicates and are happy to share a fate.
 */
export function findingKey(f) {
    if (f.action === 'passport') return `passport|${partKey(f)}`.toLowerCase();
    // Keys are kept without case; a name beside a term spelt alike says it is one.
    return [f.action, String(f.entry || f.fix?.original || ''), f.issue, ...(f.besideTerm ? ['name'] : [])].join('|').toLowerCase();
}

/**
 * The findings still worth showing, resolved against the glossary as it is now.
 *
 * Findings are matched to rows by the text of `original`, never by position.
 * Position was tried first and is wrong in both directions: deleting one row
 * shifted every finding below it onto the wrong entry, so the whole review had
 * to be discarded on any deletion — which meant accepting one proposal threw
 * away every proposal not yet looked at. And it still missed the case it existed
 * to catch, since renaming an entry to a string of the same length left the
 * indices intact and the findings pointing at something else.
 *
 * Matching by text needs no such guard, and it lets each finding answer for
 * itself: one that has been acted on disappears because the glossary now says
 * what it asked for, and one that has not stays until it is dealt with.
 *
 * @param {string} [bookText] the source, for retiring merges that would delete
 *   an entry the surviving one does not match — see losesCoverage.
 * @param {object} [passport] as it is now, for the findings about its parts.
 * @returns {{byRow: Array<Array<object>>, additions: Array, passport: Array, decided: Array, count: number}}
 *   `count` — how many are open, wherever they are listed
 */
export function outstandingFindings(review, glossary, bookText = '', passport = null) {
    const byRow = glossary.map(() => []);
    const additions = [];
    const parts = [];
    const lower = list => new Set((list || []).map(k => String(k).toLowerCase()));
    const dismissed = lower(review?.dismissed);
    const handled = lower(review?.handled);
    // Closed by a person — wrong, or dealt with by hand — and still about
    // something in the glossary, so that taking one back brings it back.
    const decided = new Map();

    const find = entryFinder(glossary);
    const has = value => find(value) !== null;
    const { prime } = resolveLinks(glossary);

    // Proposals carried over from the translation review sit in their own list:
    // a new glossary review overwrites `findings`, and these are a person's
    // decision to bring something here, not the model's word to be replaced.
    for (const recorded of [...(review?.findings || []), ...(review?.transferred || [])]) {
        // Keyed as recorded, so a dismissal made before a merge was recast as a
        // link still holds.
        const key = findingKey(recorded);
        const closed = dismissed.has(key) ? 'dismissed' : handled.has(key) ? 'handled' : null;
        const f = recastMerge(recorded, find, glossary);

        // Gone once the note or the dossier reads otherwise, whoever changed it.
        if (f.action === 'passport') {
            const fix = openChanges(passport, f);
            if (!fix) continue;
            if (closed) decided.set(key, { key, closed, action: f.action, entry: f.entry, detail: f.problem });
            else parts.push({ ...f, fix, key });
            continue;
        }

        // A proposed entry that is now in the glossary was accepted.
        if (f.action === 'add') {
            const original = String(f.fix?.original || '').trim();
            if (!original || inGlossary(find, glossary, f.fix)) continue;
            if (closed) decided.set(key, { key, closed, action: f.action, entry: original, detail: f.problem });
            else additions.push({ ...f, key });
            continue;
        }

        // Gone from the glossary means dealt with — deleted outright, or renamed
        // by someone who had the finding in front of them.
        const target = find(f.entry);
        if (!target) continue;

        // A merge that would delete an entry the survivor cannot reach is refused
        // when a review is recorded — but reviews recorded before that check
        // existed are still on disk, and the advice in them is still on screen.
        // Applying the test here as well retires it without paying for a fresh
        // review, which is the only other way a person would ever be rid of it.
        if (f.action === 'merge' && bookText && has(f.mergeInto)
            && losesCoverage(target.term, find(f.mergeInto).term, bookText)) continue;

        // A merge needs both halves; once one is gone there is nothing to merge.
        if (f.action === 'merge' && !has(f.mergeInto)) continue;

        // Linked after the review ran: the person answered it that way.
        if (f.action === 'merge'
            && linked(prime, target.index, find(f.mergeInto).index)) continue;

        let linkTo;
        if (f.action === 'link') {
            const into = find(f.linkTo);
            if (!into) continue;
            const link = linkBetween(glossary, prime, target.index, into.index);
            // Done, or no longer possible; either way nothing to show.
            if (link.reason || link.clone !== target.index) continue;
            linkTo = glossary[link.head].original;
        }

        let fix = f.fix;
        if (f.action === 'edit') {
            // Only the fields that still differ. Applying half a proposal and
            // saving should leave the other half outstanding, not repeat the
            // part already done.
            fix = Object.fromEntries(Object.entries(f.fix || {}).filter(([field, value]) =>
                String(target.term[field] || '').trim() !== String(value).trim()));
            if (!Object.keys(fix).length) continue;
        }

        if (closed) {
            decided.set(key, { key, closed, action: f.action, entry: target.term.original, detail: f.problem });
            continue;
        }

        byRow[target.index].push({
            kind: 'model',
            ...(f.from ? { from: f.from } : {}),
            detail: f.problem,
            action: f.action,
            issue: f.issue,
            quote: f.quote,
            fix,
            mergeInto: f.mergeInto,
            linkTo,
            ...(f.removeForms ? { removeForms: f.removeForms.filter(has) } : {}),
            key,
        });
    }
    return {
        byRow, additions, passport: parts, decided: [...decided.values()],
        count: byRow.reduce((n, list) => n + list.length, 0) + additions.length + parts.length,
    };
}
