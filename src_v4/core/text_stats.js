/**
 * Finding glossary entries in the source text, and the one measurement left
 * that needs no model: a character's gender from the pronouns after their name
 * (14 right, 0 wrong, 2 abstentions out of 16 names), which the glossary editor
 * uses to fill a missing gender.
 *
 * Narrative person and the candidate cast were measured here too and handed to
 * the passport as evidence; the passport now reads the book for itself, and
 * those went.
 *
 * Everything script-specific — pronouns, sentence ends — comes from
 * language.js, and the result carries `supported` so an unsupported script
 * reads as "not measured" rather than as "measured as nothing".
 */

import { profileForText } from './language.js';

const WORD = '[\\p{L}\\p{N}]';

// Scripts written without spaces between words. A boundary assertion next to
// one of these can never hold: 魏婴 is always flanked by more Han characters,
// which are letters too, so requiring a non-letter neighbour finds 1 of its 5
// occurrences and 0 of 江厌离's 2. For these scripts a plain substring match is
// the correct behaviour, not a fallback.
const UNSPACED_SCRIPT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u;

/**
 * Match a term as a whole word, per side.
 *
 * The assertion is dropped only on the side whose own character belongs to an
 * unspaced script, so a Latin term inside a Chinese text still gets its
 * boundaries and a mixed term gets one of each.
 *
 * A space inside the term matches any run of whitespace, because books arrive
 * hard-wrapped and a two-word term lands across the fold. Sterling's Junk DNA is
 * wrapped at about seventy columns, and "Modelview Matrix" sits in it as
 * "Modelview\nMatrix": the glossary counted it zero times, the hygiene report
 * called it absent, and — the part that mattered — the translator was never
 * handed it for the chunk it appears in. Twelve of that book's terms were
 * invisible this way, "San Jose" and "Ruben Gutierrez" among them, which are
 * exactly the kind that drift when nobody is holding them still.
 */
export function wholeWordRegex(term, flags = 'giu') {
    const text = String(term);
    return bounded(text, escapeTerm(text), flags);
}

/** `pattern` with the whole-word boundaries `text` calls for, per side. */
function bounded(text, pattern, flags) {
    const left = UNSPACED_SCRIPT.test(text[0] || '') ? '' : `(?<!${WORD})`;
    const right = UNSPACED_SCRIPT.test(text[text.length - 1] || '') ? '' : `(?!${WORD})`;
    return new RegExp(`${left}${pattern}${right}`, flags);
}

/** Literal text as a pattern, any run of whitespace standing for any other. */
function escapeTerm(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
}

/** The first character in either case, the rest literal: "the" → "[tT]he". */
function eitherCaseFirst(text) {
    const first = text[0] || '';
    const lower = first.toLowerCase(), upper = first.toUpperCase();
    const head = lower === upper ? escapeTerm(first) : `[${lower}${upper}]`;
    return head + escapeTerm(text.slice(1));
}

// English articles only: every book so far is English. Another language's go
// here when a book in it needs them.
const LEADING_ARTICLE = /^(the|an?)\s+/i;

/**
 * A character's name, matched with its case.
 *
 * Case-insensitive matching made every name that is also a word fire on the
 * word: in Crystal Society the narrator Face was handed to the translator, with
 * her dossier, on 137 fragments — 112 of them only for "face". Heart, Safety,
 * God and Dream went the same way. A name is written with its capitals, so its
 * capitals decide.
 *
 * Three spellings still count as the name, because the text writes them for
 * reasons that have nothing to do with the word:
 * - a leading article in either case, since mid-sentence it is lower case: in
 *   Crystal Society "The Advocate" is written so 3 times and "the Advocate" 4
 *   more; in Morphotrophic "the Scavenger" 3 times against "The Scavenger" once;
 * - a name the glossary starts in lower case, capitalised at a sentence start;
 * - the whole name in capitals, as headings and text messages write it.
 */
export function nameRegex(name, flags = 'gu') {
    const text = String(name).trim();
    const article = LEADING_ARTICLE.exec(text);
    const asWritten = article
        ? eitherCaseFirst(article[1]) + '\\s+' + escapeTerm(text.slice(article[0].length))
        : /^\p{Ll}/u.test(text) ? eitherCaseFirst(text) : escapeTerm(text);
    const capitals = text.toUpperCase();
    const pattern = capitals === text ? asWritten : `(?:${asWritten}|${escapeTerm(capitals)})`;
    return bounded(text, pattern, flags.replace('i', ''));
}

/**
 * How a glossary entry is found in text — the one rule for the cheat sheet and
 * everything that counts, verifies or moves entries on its behalf. A name
 * (type "name") by nameRegex, with its case; any other entry by wholeWordRegex,
 * in any case.
 *
 * @param {{original: string, type?: string}} entry
 * @param {boolean} [global]  for exec/match loops that walk every occurrence
 */
export function entryRegex(entry, global = false) {
    const original = String(entry?.original ?? '').trim();
    return entry?.type === 'name'
        ? nameRegex(original, global ? 'gu' : 'u')
        : wholeWordRegex(original, global ? 'giu' : 'iu');
}

/**
 * How often a glossary entry is found in `text`, the way the cheat sheet finds
 * it (see entryRegex). A bare string is counted as a term, in any case.
 */
export function countOccurrences(text, entry) {
    const re = typeof entry === 'string' ? wholeWordRegex(entry) : entryRegex(entry, true);
    return (text.match(re) || []).length;
}

/**
 * Gender of a name from the pronouns that follow it across the whole book.
 * A single chunk rarely shows it; the book as a whole shows it clearly.
 *
 * In European prose counting stops at the end of the sentence rather than after
 * a fixed number of characters: a wider window picks up the pronouns of whoever
 * is mentioned next and starts assigning genders to places. Measured on 16 names
 * with a known answer, sentence scope gives 14 right, 0 wrong, 2 abstentions; a
 * 120-character window gets 2 of them wrong. Chinese, Japanese and Korean run
 * topic chains where the pronoun lands in the *next* sentence, so their profiles
 * ask for a plain window instead — see genderScope in language.js.
 *
 * Reliable on frequently mentioned bare names, unreliable on titled forms
 * ("Ms. Barnaby") and place names — so callers should treat `gender` as a hint
 * and keep the counts around to show how much evidence is behind it.
 *
 * Scope is measured in characters, which suits scripts where a character is
 * roughly a letter. In Han and kana a character is closer to a word, so the cap
 * scales down with the script — 200 Han characters is a page, not a sentence.
 *
 * @returns {{gender: 'm'|'f'|null, masculine: number, feminine: number, supported: boolean}}
 */
export function genderFromPronouns(text, name, maxScope = null) {
    const profile = profileForText(text);
    if (!profile.supports.gender || !profile.gender) {
        return { gender: null, masculine: 0, feminine: 0, supported: false };
    }
    const scopeCap = maxScope ?? (profile.spaced ? 200 : 60);

    // With its case: pronouns near "face" say nothing about Face.
    const re = nameRegex(name, 'gu');
    // Compiled once per name, not once per occurrence: a name mentioned 200
    // times used to build 400 regexes, and the pronoun tables are the largest
    // patterns in the file.
    const masculineRe = new RegExp(profile.gender.masculine.source, profile.gender.masculine.flags);
    const feminineRe = new RegExp(profile.gender.feminine.source, profile.gender.feminine.flags);

    let m, masculine = 0, feminine = 0;
    while ((m = re.exec(text)) !== null) {
        // Bound the slice by the widest scope that can be read, instead of
        // copying the rest of the book at every occurrence.
        const start = m.index + m[0].length;
        const after = text.slice(start, start + scopeCap);
        const sentenceEnd = profile.genderScope === 'sentence' ? after.search(profile.sentenceEnd) : -1;
        const scope = sentenceEnd < 0 ? after : after.slice(0, sentenceEnd);
        masculine += (scope.match(masculineRe) || []).length;
        feminine += (scope.match(feminineRe) || []).length;
    }

    let gender = null;
    if (masculine + feminine >= 3) {
        if (masculine > feminine * 1.5) gender = 'm';
        else if (feminine > masculine * 1.5) gender = 'f';
    }
    return { gender, masculine, feminine, supported: true };
}
