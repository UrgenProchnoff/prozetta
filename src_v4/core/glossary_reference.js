/**
 * What an edit from the series' earlier book may change (tools/reference.js).
 *
 * The earlier book is binding on how a thing is called and on a character's
 * gender, and on nothing else. Its notes describe the cast as that book left
 * them: on Glebia 40 of the 64 edits that survived the checks rewrote a note,
 * nearly always into a thinner one — "Everett Stone, an Alliance controller"
 * in place of a dossier that already knew book two. And a ship's name, written
 * in the text without the quotation marks the glossary keeps as part of its
 * translation, came back as a difference that is none: «Ленточка» → Ленточка.
 */

const unquoted = (s) => String(s || '').replace(/[«»"„”“]/g, '').trim();

/**
 * The binding part of an edit: translation and gender, without a translation
 * that differs only in quotation marks.
 *
 * @returns {{item: object, dropped: Array<'notes'|'other'|'quotesOnly'>}} the
 *   item with only that left in its fix — an empty fix is then refused by the
 *   glossary review's own check as changing nothing — and what was taken out
 */
export function bindingEdit(item, glossary) {
    if (!item || typeof item !== 'object' || !item.fix || typeof item.fix !== 'object') return { item, dropped: [] };
    const key = String(item.entry || '').trim().toLowerCase();
    const entry = glossary.find(t => String(t.original || '').trim().toLowerCase() === key);
    const fix = {};
    const dropped = [];
    for (const [field, value] of Object.entries(item.fix)) {
        if (field === 'gender') fix.gender = value;
        else if (field === 'translation') {
            if (entry && unquoted(value) === unquoted(entry.translation)) dropped.push('quotesOnly');
            else fix.translation = value;
        } else dropped.push(field === 'notes' ? 'notes' : 'other');
    }
    return { item: { ...item, fix }, dropped };
}
