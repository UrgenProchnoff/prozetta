/**
 * A glossary made in one chat over the whole book (tools/prep.js).
 *
 * Extraction chunk by chunk, then consolidation thirty terms at a time, made
 * one book's glossary 1,136 entries: every case form its own entry, 40% of them
 * found in a single chunk, duplicates in quotation marks with translations that
 * disagree. Neither step ever saw the list or the book whole. A model with a
 * million-token window can see both, so it is asked once per kind — names, then
 * terms — for one entry per word with the forms the text actually uses.
 *
 * The model proposes; this file decides what the glossary keeps, by the same
 * rule the cheat sheet uses to find an entry (entryRegex):
 * - a form not found in the text is dropped: the cheat sheet would never use it;
 * - a word found in only one chunk is dropped whole: the translator sees every
 *   use of it at once and needs no reminder to translate it the same way;
 * - a form already claimed by an earlier entry is dropped from the later one.
 * Every drop is reported, nothing is decided silently.
 *
 * Forms keep the glossary's existing shape, so the editor, the cheat sheet and
 * the review need nothing new: the forms of a name are clones linked to the
 * full name ("= Myrton Grunwald", glossary_links.js); the forms of a term are
 * entries of their own with the same translation, which the prune already
 * groups by that translation.
 */
import { entryRegex } from './text_stats.js';
import { locateQuote, flatten } from './quoted_spans.js';

/** A word found in fewer chunks than this is translated once and needs no entry. */
export const MIN_CHUNKS = 2;

const GENDERS = new Set(['m', 'f', 'n']);
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/**
 * The entries of one answer, normalised. Accepts {entries: [...]} or a bare list.
 * `forms` may be an object (form → translation) or a list of strings (forms
 * translated like the entry).
 *
 * @returns {Array<{original, translation, gender?, notes?, forms: Array<[string, string]>, quote?}>}
 */
export function answerEntries(raw) {
    const list = Array.isArray(raw) ? raw : (Array.isArray(raw?.entries) ? raw.entries : []);
    const out = [];
    for (const item of list) {
        const original = clean(item?.original);
        const translation = clean(item?.translation);
        if (!original || !translation) continue;
        let forms = [];
        if (Array.isArray(item.forms)) forms = item.forms.map(f => [clean(f), translation]);
        else if (item.forms && typeof item.forms === 'object') {
            forms = Object.entries(item.forms).map(([f, t]) => [clean(f), clean(t) || translation]);
        }
        const gender = String(item.gender || '').trim().toLowerCase().charAt(0);
        out.push({
            original,
            translation,
            gender: GENDERS.has(gender) ? gender : undefined,
            notes: clean(item.notes) || undefined,
            forms: forms.filter(([f]) => f && f !== original),
            quote: clean(item.quote) || undefined,
        });
    }
    return out;
}

/**
 * Build the glossary from the answers.
 *
 * @param {{names: object|Array, terms: object|Array}} answers  parsed JSON of each answer
 * @param {Array<{original: string}>} chunks
 * @param {{reference?: string, minChunks?: number}} [opts]
 *   `reference` — the earlier book's translation: a translation the model says it
 *   took from there is confirmed by its quote, and listed when the quote is not
 *   found. `minChunks` — a word must be found in at least this many chunks (2).
 * @returns {{glossary: Array, report: {
 *     names: number, terms: number,
 *     single: string[], notFound: string[], missingForms: string[],
 *     taken: string[], unconfirmed: string[], confirmed: number }}}
 *   `single` — words found in fewer than minChunks chunks; `notFound` — words not
 *   found at all; `missingForms` — "form (word)" not in the text; `taken` —
 *   "form (word)" already claimed by an earlier word; `unconfirmed` — words whose
 *   quote from the earlier book is not in it.
 */
export function prepGlossary(answers, chunks, { reference = '', minChunks = MIN_CHUNKS } = {}) {
    const texts = chunks.map(c => String(c.original || ''));
    const report = { names: 0, terms: 0, single: [], notFound: [], missingForms: [], taken: [], unconfirmed: [], confirmed: 0 };
    const preparedRef = reference ? flatten(reference) : null;

    // Names first: a capitalised word is a name before it is a term, and the
    // terms answer is told not to repeat them.
    // A name is matched with its case, a term in any case: two names collide only
    // when spelt alike, a term collides with anything spelt alike in any case.
    const exact = new Set();
    const lower = new Set();
    const glossary = [];
    for (const [type, raw] of [['name', answers.names], ['term', answers.terms]]) {
        const key = (form) => type === 'name' ? form : form.toLowerCase();
        const claimedKey = (form) => type === 'name' ? exact.has(form) : lower.has(form.toLowerCase());
        const claim = (form) => { exact.add(form); lower.add(form.toLowerCase()); };

        for (const entry of answerEntries(raw)) {
            const where = new Set();
            const found = (form) => {
                const re = entryRegex({ original: form, type });
                let any = false;
                texts.forEach((t, i) => { if (re.test(t)) { where.add(i); any = true; } });
                return any;
            };

            if (claimedKey(entry.original)) { report.taken.push(`${entry.original} (${entry.original})`); continue; }
            found(entry.original);
            const forms = [];
            for (const [form, translation] of entry.forms) {
                if (claimedKey(form) || forms.some(([f]) => key(f) === key(form))) {
                    report.taken.push(`${form} (${entry.original})`);
                    continue;
                }
                if (!found(form)) { report.missingForms.push(`${form} (${entry.original})`); continue; }
                forms.push([form, translation]);
            }

            if (!where.size) { report.notFound.push(entry.original); continue; }
            if (where.size < minChunks) { report.single.push(entry.original); continue; }

            if (entry.quote && preparedRef) {
                if (locateQuote(reference, entry.quote, preparedRef).occurrences) report.confirmed++;
                else report.unconfirmed.push(entry.original);
            }

            claim(entry.original);
            for (const [form] of forms) claim(form);

            glossary.push({
                original: entry.original,
                translation: entry.translation,
                type,
                ...(type === 'name' && entry.gender ? { gender: entry.gender } : {}),
                ...(entry.notes ? { notes: entry.notes } : {}),
            });
            for (const [form, translation] of forms) {
                glossary.push(type === 'name'
                    ? { original: form, translation, type, ...(entry.gender ? { gender: entry.gender } : {}), notes: `= ${entry.original}` }
                    : { original: form, translation, type, ...(entry.notes ? { notes: entry.notes } : {}) });
            }
            report[type === 'name' ? 'names' : 'terms']++;
        }
    }
    return { glossary, report };
}
