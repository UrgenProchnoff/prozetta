/**
 * The passport beside the glossary: where the two say different things.
 *
 * A translator gets both — a note that calls a character one name and an entry
 * that calls her another — and follows whichever it read last. Both are written
 * by a model, in separate answers, and nothing compared them: in one book a note
 * named four characters otherwise than the glossary did, in another a dossier had
 * one catchword and the entry a second, and it was the review of the finished
 * translation that noticed, by the discord in the text.
 *
 * So the glossary review reads the passport too. Where the entry is wrong the
 * finding is an ordinary one; where the passport is, it is a finding about a
 * note or a dossier, carrying the whole corrected text. This module names those
 * parts, checks such findings, and puts an accepted one in place.
 */
import { fingerprint } from './book_call.js';

const trimmed = v => String(v ?? '').trim();

/**
 * The parts of a passport that can disagree with the glossary: its notes, but
 * for those a person has turned down, and the characters' dossiers.
 *
 * `target` is the object inside the passport, `field` where its text sits.
 */
export function passportParts(passport) {
    const notes = (passport?.notes || [])
        .filter(n => n && n.status !== 'rejected' && trimmed(n.advice))
        .map((n, i) => ({ part: 'note', number: i + 1, label: trimmed(n.topic) || trimmed(n.advice).slice(0, 60), target: n, field: 'advice' }));
    const characters = (passport?.characters || [])
        .filter(c => c && trimmed(c.name))
        .map(c => ({ part: 'character', label: trimmed(c.name), target: c, field: 'dossier' }));
    return [...notes, ...characters];
}

/** The same for the model, or null when there is nothing to compare. */
export function passportEvidence(passport) {
    const parts = passportParts(passport);
    if (!parts.length) return null;
    return {
        notes: parts.filter(p => p.part === 'note')
            .map(p => ({ note: p.number, topic: trimmed(p.target.topic) || undefined, text: trimmed(p.target.advice) })),
        characters: parts.filter(p => p.part === 'character')
            .map(p => ({ character: p.label, gender: p.target.gender || undefined, text: trimmed(p.target.dossier) || undefined })),
    };
}

/** The part a model's finding names: a note by its number, a character by name. */
export function namedPart(parts, item) {
    if (item?.note != null && item.note !== '') {
        return parts.find(p => p.part === 'note' && p.number === Number(item.note)) || null;
    }
    const name = trimmed(item?.character).toLowerCase();
    return name ? parts.find(p => p.part === 'character' && p.label.toLowerCase() === name) || null : null;
}

/** What of a fix would change the part as it is now: `text`, and a character's `gender`. */
export function partChanges(part, { text, gender } = {}) {
    const changes = {};
    if (trimmed(text) && trimmed(text) !== trimmed(part.target[part.field])) changes.text = trimmed(text);
    if (part.part === 'character' && gender && gender !== part.target.gender) changes.gender = gender;
    return changes;
}

/** A finding about a part, tied to the text it was made on. */
export const partFinding = (part, fix) => ({
    part: part.part, entry: part.label, was: trimmed(part.target[part.field]), fix,
});

/**
 * The part a recorded finding is about, if it still reads as it did. Corrected,
 * deleted or turned down since, by this finding or by hand, it is not found:
 * the correction was to a text that is gone, and putting it in place would undo
 * whatever replaced it.
 */
function partOf(passport, f) {
    return passportParts(passport).find(p => p.part === f.part && p.label === f.entry
        && trimmed(p.target[p.field]) === f.was) || null;
}

/** What a recorded finding would still change, or null. */
export function openChanges(passport, f) {
    const part = partOf(passport, f);
    const changes = part ? partChanges(part, f.fix) : {};
    return Object.keys(changes).length ? changes : null;
}

/**
 * Put a finding's correction into the passport, in place: a note keeps its
 * decision and its boundaries. False when the part no longer reads as it did.
 */
export function applyPassportFinding(passport, f) {
    const changes = openChanges(passport, f);
    if (!changes) return false;
    const { target, field } = partOf(passport, f);
    if (changes.text) target[field] = changes.text;
    if (changes.gender) target.gender = changes.gender;
    return true;
}

/** The text of a finding's key: dismissed, it holds while the part reads as it did. */
export const partKey = f => `${f.part} ${f.entry} ${fingerprint(f.was)}`;

/** What of the passport the review rests on, for its fingerprint; '' without one. */
export const passportPrint = passport => {
    const evidence = passportEvidence(passport);
    return evidence ? JSON.stringify(evidence) : '';
};
