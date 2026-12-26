/**
 * Thinning a glossary: which entries are one word, and what removing it takes.
 *
 * Extraction over small chunks files every form a word takes: one Polish book
 * came to 2292 entries for 756 words. Counted by entries it was three times over
 * the size asked for while its words were under it, and a word met in ten chunks
 * in five cases read as five rare ones. So the model is shown words, one row
 * each, and names a word; the entries that go with it are found here. An entry is
 * found as a whole word in exactly its own form, so a form left behind — or a
 * main entry gone from under its forms — would be worse than either.
 *
 * No language's grammar is assumed. Forms are told by what the glossary itself
 * says: a link, or for terms the same translation.
 */
import { resolveLinks } from './glossary_links.js';

/** A spelling or a translation without what does not tell words apart: case and quotation marks. */
const plain = (value) => String(value || '').toLowerCase()
    .replace(/[«»"„”“]/g, '').replace(/\s+/g, ' ').trim();

/**
 * Forms of one word: a name's by their link to its prime, a term's by their
 * translation, and either's by the same spelling. Names translated alike are not
 * one name — "Joe" and "Jo" both come out as «Джо».
 *
 * @returns {Array<number|null>} a group number per entry, or null for an entry
 *   that stands alone; numbered from 1 in the glossary's own order
 */
export function pruneGroups(glossary) {
    const parent = glossary.map((_, i) => i);
    const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const join = (a, b) => { parent[find(a)] = find(b); };
    const seen = new Map();
    const same = (key, i) => { if (seen.has(key)) join(i, seen.get(key)); else seen.set(key, i); };
    glossary.forEach((term, i) => {
        const name = term?.type === 'name';
        if (plain(term?.original)) same(`spelling|${name}|${plain(term.original)}`, i);
        if (!name && plain(term?.translation)) same(`translation|${plain(term.translation)}`, i);
    });
    resolveLinks(glossary).prime.forEach((p, i) => { if (p != null) join(i, p); });

    const size = new Map();
    glossary.forEach((_, i) => size.set(find(i), (size.get(find(i)) || 0) + 1));
    const number = new Map();
    return glossary.map((_, i) => {
        const root = find(i);
        if (size.get(root) < 2) return null;
        if (!number.has(root)) number.set(root, number.size + 1);
        return number.get(root);
    });
}

/**
 * The glossary as words, in its own order.
 *
 * @returns {Array<{head: number, members: number[], checked: boolean}>} `head` —
 *   the entry the word goes by: the prime of a name, the first entry of a term;
 *   `checked` — a person has settled at least one of its entries
 */
export function glossaryWords(glossary) {
    const groups = pruneGroups(glossary);
    const { prime } = resolveLinks(glossary);
    const words = new Map();
    groups.forEach((g, i) => {
        const key = g ?? `alone ${i}`;
        if (!words.has(key)) words.set(key, []);
        words.get(key).push(i);
    });
    return [...words.values()].map(members => ({
        head: members.find(i => members.some(j => prime[j] === i)) ?? members[0],
        members,
        checked: members.some(i => Boolean(glossary[i].checked)),
    }));
}

/**
 * A pruning answer turned into removals of whole words.
 *
 * Whichever of its entries the model named, a word goes once, under its main
 * entry, with the rest in `removeForms`. Refused, with why: anything but a
 * removal ('notRemove'), and a word a person has settled any entry of
 * ('checked'). An item naming no entry is left for verifyFindings, which counts
 * it as unknownEntry.
 *
 * @returns {{list: Array<object>, reasons: Map<object, string>}}
 */
export function wordRemovals(answer, glossary) {
    const words = glossaryWords(glossary);
    const byExact = new Map();
    const byLower = new Map();
    for (const word of words) {
        for (const i of word.members) {
            const original = String(glossary[i].original || '').trim();
            if (!byExact.has(original)) byExact.set(original, word);
            if (!byLower.has(original.toLowerCase())) byLower.set(original.toLowerCase(), word);
        }
    }
    const list = [];
    const reasons = new Map();
    const taken = new Set();
    for (const item of answer) {
        const entry = String(item?.entry || '').trim();
        const word = byExact.get(entry) || byLower.get(entry.toLowerCase());
        if (String(item?.action || '').trim().toLowerCase() !== 'remove') reasons.set(item, 'notRemove');
        else if (word?.checked) reasons.set(item, 'checked');
        if (reasons.has(item) || !word) { list.push(item); continue; }
        if (taken.has(word)) continue;
        taken.add(word);
        list.push({
            ...item,
            entry: glossary[word.head].original,
            removeForms: word.members.filter(i => i !== word.head).map(i => glossary[i].original),
        });
    }
    return { list, reasons };
}
