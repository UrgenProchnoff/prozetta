/**
 * The cheat sheet: the part of the glossary one chunk needs, as the lines the
 * translation prompt carries.
 */
import { entryRegex } from './text_stats.js';
import { linkTarget, MAX_NOTE_CHARS } from './glossary_links.js';

// Substring matching turned nearly half the cheat sheet into noise: "HA" fired
// inside "charles", "M" inside "memory", "ICE" inside "noticed". entryRegex
// matches whole words, falls back to a plain substring in Chinese or Japanese,
// where nothing is space-separated, and matches a name with its case, so the
// narrator Face is not handed over for every "face".
const termRegexCache = new Map();

function cachedTermRegex(term) {
    const key = `${term.type === 'name' ? 'name' : 'term'}|${term.original}`;
    let re = termRegexCache.get(key);
    if (!re) {
        re = entryRegex(term);
        termRegexCache.set(key, re);
    }
    return re;
}

/**
 * Names whose gender the glossary states two ways.
 *
 * Extraction files one character under several entries, and they can disagree —
 * "Detective Sergeant Smith"=m beside "Sue Smith"=f for the same woman. Passing
 * that into the prompt is worse than passing nothing: it would order masculine
 * agreement in a female narrator's chapters. The hygiene tool reports these for
 * a human to settle, but the pipeline must stay safe on a glossary nobody has
 * cleaned yet, so a contradicted name simply travels without its gender.
 *
 * Only the bare name loses it. "Kay Coolidge" is one person whatever "Coolidge"
 * says — it is the surname that can belong to her or to her husband — and
 * dropping the full name's gender too sent the translator a widow with no
 * gender at all.
 *
 * @param {Array<object>} glossary
 * @param {Array<number|null>} [prime]  from resolveLinks: entry i's prime, or null
 * @returns {Set<string>} lower-cased originals
 */
export function contradictedNames(glossary, prime = []) {
    // A clone's own gender is never sent — its prime's is — so it can contradict
    // nothing.
    const own = glossary.filter((_, i) => prime[i] == null);
    const singles = new Map();
    for (const term of own) {
        const name = String(term?.original || '').trim();
        if (term?.type === 'name' && name && !/\s/.test(name)) singles.set(name.toLowerCase(), term);
    }

    const contradicted = new Set();
    for (const term of own) {
        const name = String(term?.original || '').trim();
        if (term?.type !== 'name' || !name || !/\s/.test(name)) continue;
        for (const part of name.split(/\s+/)) {
            if (part.length <= 2) continue;
            const inner = singles.get(part.toLowerCase());
            if (inner && term.gender && inner.gender && term.gender !== inner.gender) {
                contradicted.add(String(inner.original).toLowerCase());
            }
        }
    }
    return contradicted;
}

const GENDER_WORD = { m: 'муж', f: 'жен', n: 'ср' };

/**
 * The cheat sheet for one chunk: every glossary entry the text mentions.
 *
 * Carries more than the translation. Gender is what Russian agreement needs for
 * any character named in the chunk ("Элейн сказала", not "сказал"), and the
 * note is what tells a translator which of two same-named people this is. Both
 * sat unused in the glossary while the prompt saw only "original -> translation".
 *
 * Forms of one person share a line: a chunk saying "Maria Johnson" also matches
 * "Johnson", and listing both repeats the person, once with the thin note. The
 * line names the forms found, and the gender and note are the prime's — so a
 * chunk that says only "Johnson" still learns who she is.
 *
 * @param {string} text  the chunk's source text
 * @param {Array<object>} glossary
 * @param {Set<string>} [contradicted]  from contradictedNames
 * @param {Array<number|null>} [prime]  from resolveLinks
 * @param {{brief?: boolean}} [options]  `brief`: no notes, and forms translated
 *   alike share the translation — for a chat that holds the whole glossary
 * @returns {string} one line per person or term, empty when nothing matches
 */
export function cheatSheet(text, glossary, contradicted = new Set(), prime = [], { brief = false } = {}) {
    const groups = new Map(); // prime index -> indices of its forms found here
    glossary.forEach((term, index) => {
        const original = String(term?.original || '').trim();
        if (!original) return;
        if (!cachedTermRegex({ original, type: term.type }).test(text)) return;
        const root = prime[index] ?? index;
        if (!groups.has(root)) groups.set(root, []);
        groups.get(root).push(index);
    });

    const hits = [];
    for (const [root, found] of groups) {
        // The prime first when it is among them: it is the full form.
        found.sort((a, b) => (a === root ? -1 : b === root ? 1 : a - b));
        const head = glossary[root];
        const originals = found.map(i => String(glossary[i].original).trim());
        const translations = found.map(i => glossary[i].translation);
        const line = `${originals.join(' / ')} -> ${(brief ? [...new Set(translations)] : translations).join(' / ')}`;
        hits.push(line + genderOf(head, contradicted) + (brief ? '' : noteOf(head)));
    }
    return (brief ? [...new Set(hits)] : hits).join('\n');
}

// Gender only for people: on a term it is the grammatical gender of the
// translation, which the model can see for itself and which is wrong
// often enough in the glossary to be worth leaving out.
function genderOf(term, contradicted) {
    const gender = term.type === 'name' ? GENDER_WORD[term.gender] : null;
    return gender && !contradicted.has(String(term.original).trim().toLowerCase()) ? ` (${gender})` : '';
}

function noteOf(term) {
    // A link that resolved to nothing tells the translator nothing either.
    const note = linkTarget(term.notes) === null ? String(term.notes || '').trim() : '';
    return note && ` — ${note.length > MAX_NOTE_CHARS ? note.slice(0, MAX_NOTE_CHARS) + '…' : note}`;
}

/** Two spellings that begin alike: most likely forms of one word. */
export function sameStem(a, b) {
    const [x, y] = [a, b].map(s => String(s).trim().toLowerCase().split(/\s+/)[0]);
    let n = 0;
    while (n < x.length && x[n] === y[n]) n++;
    return n >= 3 && n * 2 >= Math.min(x.length, y.length);
}

/**
 * The whole glossary, a line per word, for the head of a chat.
 *
 * The cheat sheet finds an entry in exactly the form it is written in, so an
 * inflected form nobody listed reaches the translator with no hint — on Polish
 * books often before the first form that is listed. A model that has seen the
 * whole list knows the word in any form, so here the forms go: one is kept only
 * where it says something of its own — another translation ("Johnson" beside
 * "Maria Johnson") or another word altogether. A name's forms are those linked to
 * it: two names translated alike may be two people, each with a note.
 *
 * @returns {Map<string, string>} the line's main original → the line
 */
export function wholeGlossary(glossary, contradicted = new Set(), prime = []) {
    const alike = s => String(s || '').toLowerCase().replace(/[«»"„”“]/g, '').replace(/\s+/g, ' ').trim();
    const kept = []; // {head, shown}: the entry the line is about, and those named in it
    const byRoot = new Map();
    const byTranslation = new Map();
    const same = (a, b) => alike(a.translation) === alike(b.translation) && sameStem(a.original, b.original);
    const oneWord = (a, b) => (a.type === 'name' ? alike(a.original) === alike(b.original) : same(a, b));
    glossary.forEach((term, i) => {
        if (prime[i] != null || !String(term?.original || '').trim() || !String(term.translation || '').trim()) return;
        // Forms of a term are entries of their own, told by the translation.
        const key = `${term.type === 'name'}|${alike(term.translation)}`;
        const line = (byTranslation.get(key) || []).find(l => oneWord(l.head, term));
        if (line) {
            byRoot.set(i, line);
            if (!noteOf(line.head) && noteOf(term)) line.note = line.note || noteOf(term);
            return;
        }
        const fresh = { head: term, shown: [term], note: noteOf(term) };
        kept.push(fresh);
        byRoot.set(i, fresh);
        if (!byTranslation.has(key)) byTranslation.set(key, []);
        byTranslation.get(key).push(fresh);
    });
    glossary.forEach((term, i) => {
        const line = prime[i] != null && byRoot.get(prime[i]);
        if (line && String(term.translation || '').trim() && !line.shown.some(s => same(s, term))) line.shown.push(term);
    });
    return new Map(kept.map(({ head, shown, note }) => [String(head.original).trim(),
        `${shown.map(t => String(t.original).trim()).join(' / ')} -> ${shown.map(t => t.translation).join(' / ')}`
        + genderOf(head, contradicted) + note]));
}
