/**
 * What a change to the glossary leaves behind in the finished translation.
 *
 * The glossary reaches the translator while a chunk is being translated. A
 * chunk already done keeps the old rendering until somebody sends it back, so
 * after an edit the editor says which chunks those are, and queues the ones a
 * person picks the way every other correction is queued: as advice.
 *
 * Only a new rendering or a new gender counts. A note says nothing that could
 * be looked for in the translation, and an entry added or removed has no
 * "it was this, now it is that" to tell the translator.
 */

import { chunkFinder } from './text_stats.js';

const text = (v) => String(v ?? '').trim();
// "Crystal" the person and "crystal" the material are two entries.
const entryKey = (e) => `${e?.type === 'name' ? 'name' : 'term'}|${text(e?.original)}`;
const wordsOf = (s) => text(s).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
// Cut far enough to outlast an inflection; a short word is left almost whole.
const stem = (w) => (w.length > 6 ? w.slice(0, -3) : w.length > 3 ? w.slice(0, -1) : w);

/**
 * Does a text show this rendering, in some inflected form? A guess by the
 * beginnings of its words, good for a count and not for a verdict. Renderings
 * offered as a choice ("зараза / дрянь") are shown by any one of them.
 */
export function showsRendering(translation, rendering) {
    return shows(read(translation), rendering);
}

/** A text read once, to look for many words in it. */
const read = (s) => ({ lower: String(s || '').toLowerCase(), tokens: [...new Set(wordsOf(s))] });

function shows({ lower, tokens }, rendering) {
    if (text(rendering) && lower.includes(text(rendering).toLowerCase())) return true;
    return text(rendering).split(/[/;]/).map(wordsOf).filter(a => a.length)
        .some(a => a.every(w => tokens.some(x => x.startsWith(stem(w)))));
}

/**
 * The entries whose rendering or gender is no longer what it was, forms of one
 * word changed alike as one item.
 *
 * @returns {Array<{id: string, field: 'translation'|'gender', entries: Array, from: string, to: string}>}
 */
export function glossaryChanges(before, after) {
    const was = new Map();
    for (const e of before || []) if (text(e?.original)) was.set(entryKey(e), e);
    const items = new Map();
    const add = (field, entry, from, to, by) => {
        const group = JSON.stringify([field, from, to, by]);
        if (!items.has(group)) items.set(group, { id: `glossary|${field}|${entryKey(entry)}`, field, entries: [], from, to });
        items.get(group).entries.push(entry);
    };
    for (const e of after || []) {
        const old = was.get(entryKey(e));
        if (!old) continue;
        const [from, to] = [text(old.translation), text(e.translation)];
        if (from && to && from !== to) add('translation', e, from, to, '');
        // Two people whose gender was corrected alike are still two people.
        if (e.type === 'name' && text(e.gender) && text(old.gender) !== text(e.gender)) {
            add('gender', e, text(old.gender), text(e.gender), to);
        }
    }
    return [...items.values()];
}

/**
 * Does the original have the word in a form the glossary does not list? Only
 * asked where the old rendering stands, and not of short words, whose
 * beginnings are the beginnings of too much else.
 */
function hasUnlistedForm(original, entry) {
    const words = wordsOf(entry.original);
    return words.length > 0 && words.every(w => w.length >= 5 && original.tokens.some(x => x.startsWith(stem(w))));
}

/**
 * Where those changes land: the translated chunks whose original has the word.
 *
 * An entry is found in the forms the glossary lists, and an inflected book has
 * others: one term stood in the old rendering in five chunks, one of them under
 * a form nobody had listed. Such a chunk is counted when its translation shows
 * the old rendering and not the new one.
 *
 * `missing` — those of them where the new rendering is not to be seen. When the
 * old rendering passes for the new one ("ездолет", "ездолёт") the text cannot
 * tell them apart and every chunk is counted; a gender cannot be looked for at
 * all, and `missing` is null.
 *
 * @returns {Array<object>} the items of glossaryChanges, with `chunks` and `missing`
 */
export function changeReach(before, after, chunks) {
    const changes = glossaryChanges(before, after);
    if (!changes.length || !(chunks || []).some(c => c?.translation)) return [];
    const foundIn = chunkFinder(chunks.map(c => c?.original || ''));
    const cache = new Map();
    const side = (i, field) => {
        const key = `${field}${i}`;
        if (!cache.has(key)) cache.set(key, read(chunks[i][field]));
        return cache.get(key);
    };
    return changes.map(item => {
        const at = new Set(item.entries.flatMap(e => [...foundIn(e)]).filter(i => chunks[i]?.translation));
        const alike = item.field === 'translation' && showsRendering(item.from, item.to);
        const lacks = (i) => !shows(side(i, 'translation'), item.to);
        if (item.field === 'translation' && !alike) {
            chunks.forEach((c, i) => {
                if (c?.translation && !at.has(i) && shows(side(i, 'translation'), item.from) && lacks(i)
                    && item.entries.some(e => hasUnlistedForm(side(i, 'original'), e))) at.add(i);
            });
        }
        const reached = [...at].sort((a, b) => a - b);
        const missing = item.field === 'gender' ? null : alike ? reached : reached.filter(lacks);
        return { ...item, chunks: reached, missing };
    }).filter(item => item.chunks.length);
}

/**
 * Queue the picked changes on their chunks.
 *
 * A word changed twice before the first correction was made keeps only the last:
 * the advice it had from here is replaced.
 *
 * @param {Array} reach   from changeReach
 * @param {Array<{id: string, all?: boolean}>} picks  `all` — every chunk with the
 *   word, not only those where the new rendering is missing
 * @param {{translation: Function, gender: Function}} words  the advice, in the prompts' language
 * @returns {number[]} the chunks that have something new to do
 */
export function queueChanges(chunks, reach, picks, words) {
    const touched = new Set();
    for (const pick of picks || []) {
        const item = reach.find(r => r.id === pick?.id);
        if (!item) continue;
        const own = new Set(item.entries.map(e => `glossary|${item.field}|${entryKey(e)}`));
        const names = item.entries.map(e => text(e.original));
        const advice = words[item.field](names, item.from, item.to);
        for (const i of pick.all || !item.missing ? item.chunks : item.missing) {
            chunks[i].advice = (chunks[i].advice || []).filter(a => !own.has(a.key));
            chunks[i].advice.push({ key: item.id, issue: 'glossary', advice, term: names[0] });
            touched.add(i);
        }
    }
    return [...touched].sort((a, b) => a - b);
}
