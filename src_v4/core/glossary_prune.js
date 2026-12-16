/**
 * Thinning a glossary: which entries go together, and which removals to refuse.
 *
 * Extraction over small chunks filed every form a word took — one book came out
 * at 1125 entries, 460 of them found in one chunk only — and past ~700 a
 * glossary is hard going for a person and a model alike. A model can say what
 * a translator does not need; what it cannot be trusted with is the matching:
 * an entry is found as a whole word in exactly its own form, so removing
 * "Stripsom" while "Stripsów" stays leaves the chunks that only say "Stripsom"
 * with no note at all, and the entry that stays suggests nothing is missing.
 */
import { resolveLinks } from './glossary_links.js';

const translationKey = (term) => String(term?.translation || '').toLowerCase()
    .replace(/[«»"„”“]/g, '').replace(/\s+/g, ' ').trim();

/**
 * Forms of one word: entries with the same translation, and the forms of a name
 * linked to its prime.
 *
 * @returns {Array<number|null>} a group number per entry, or null for an entry
 *   that stands alone; numbered from 1 in the glossary's own order
 */
export function pruneGroups(glossary) {
    const parent = glossary.map((_, i) => i);
    const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const join = (a, b) => { parent[find(a)] = find(b); };
    const byTranslation = new Map();
    glossary.forEach((term, i) => {
        const key = translationKey(term);
        if (!key) return;
        if (byTranslation.has(key)) join(i, byTranslation.get(key));
        else byTranslation.set(key, i);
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
 * The items of a pruning answer that must not reach the editor, with why.
 *
 * Only removals are asked for, so anything else is refused ('notRemove'); a
 * removal that leaves another form of the same word behind is refused too
 * ('partialForms'). An item naming no entry is left for verifyFindings, which
 * counts it as unknownEntry.
 *
 * @returns {Map<object, string>} item → reason
 */
export function screenRemovals(list, glossary, groups = pruneGroups(glossary)) {
    const indexOf = new Map();
    glossary.forEach((t, i) => {
        const key = String(t.original || '').trim().toLowerCase();
        if (key && !indexOf.has(key)) indexOf.set(key, i);
    });
    const at = (item) => indexOf.get(String(item?.entry || '').trim().toLowerCase());

    const reasons = new Map();
    const removed = new Set();
    for (const item of list) {
        if (String(item?.action || '').trim().toLowerCase() !== 'remove') reasons.set(item, 'notRemove');
        else if (at(item) != null) removed.add(at(item));
    }
    const members = new Map();
    groups.forEach((g, i) => { if (g != null) (members.get(g) || members.set(g, []).get(g)).push(i); });
    for (const item of list) {
        if (reasons.has(item)) continue;
        const i = at(item);
        if (i == null || groups[i] == null) continue;
        if (members.get(groups[i]).some(j => !removed.has(j))) reasons.set(item, 'partialForms');
    }
    return reasons;
}
