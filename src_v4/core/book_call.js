/**
 * Whole-book calls that a person can carry by hand.
 *
 * Every pass that reads a book in one go runs into the same wall: not the
 * model's context window but the provider's per-minute allowance over input.
 * Measured on gemini-3.7-flash's free tier, 167,852 tokens went through and
 * 195,000 was refused four times over eight minutes. The translation review of
 * Morphotrophic needs 195,472 and simply cannot be made by API on that tier.
 *
 * A web console is a different quota surface with a far larger window, so the
 * prompt can be carried there by hand and the answer carried back. That is not
 * only a way around a limit: bilingually the same review comes to 351,548
 * tokens, which no free tier will take and a million-token window will, so the
 * manual route can compare meaning against the original where the automatic one
 * can only judge the translation on its own.
 *
 * Two rules make the manual route safe to have.
 *
 * The answer goes through the identical contract — same parser, same
 * verification, same file. A hand-carried answer that skipped verification would
 * be the hole every quoted-evidence rule in this pipeline exists to prevent, and
 * it would be the widest one, because it is the route taken exactly when the
 * text is largest and hardest to check by eye.
 *
 * And the prompt carries a fingerprint of what it was built from. Between
 * copying a prompt and pasting an answer a person can fix three chunks, and then
 * the quotes no longer locate. Verification would drop them as invented, which
 * reads as a lying model rather than a moved text. The fingerprint tells the two
 * apart.
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

/**
 * The number the review about to be saved at `reviewPath` gets: one past the
 * review it replaces.
 *
 * A review file is overwritten each time, so the count has to travel inside it.
 * One written before the count existed says nothing about how many came before
 * it, but it proves there was at least one — the next is the second. A file that
 * cannot be read proves the same.
 */
export function nextReviewRound(reviewPath) {
    if (!fs.existsSync(reviewPath)) return 1;
    try {
        const previous = JSON.parse(fs.readFileSync(reviewPath, 'utf-8'));
        // A file with no review in it — only proposals sent from elsewhere
        // (the glossary's `transferred`) — counts no round.
        if (!previous.generatedAt) return 1;
        const round = previous.round;
        return Number.isInteger(round) && round > 0 ? round + 1 : 2;
    } catch {
        return 2;
    }
}

/**
 * Keep the review about to be replaced at `reviewPath`, as `dir`/<file>_<when>.json,
 * with every decision made on it. Named by when it was made rather than by its
 * round: a round starts from one again once the review file is gone.
 */
export function archiveReview(reviewPath, dir) {
    if (!fs.existsSync(reviewPath)) return null;
    let made;
    try { made = JSON.parse(fs.readFileSync(reviewPath, 'utf-8')).generatedAt; } catch { return null; }
    if (!made) return null;   // only proposals sent from elsewhere: no review was made
    fs.mkdirSync(dir, { recursive: true });
    const name = `${path.basename(reviewPath, '.json')}_${String(made).replace(/[^0-9TZ-]/g, '-')}.json`;
    fs.copyFileSync(reviewPath, path.join(dir, name));
    return name;
}

/**
 * A model's overall grade, if it gave one that means anything: a number from 1
 * to 10, kept as the model wrote it. Anything else is recorded as no grade
 * rather than coerced into one.
 */
export function reviewScore(raw) {
    const score = Number(raw?.score);
    return Number.isFinite(score) && score >= 1 && score <= 10 ? score : null;
}

/** A short, stable name for the exact text a prompt was built from. */
export function fingerprint(...parts) {
    const hash = crypto.createHash('sha1');
    for (const part of parts) hash.update(String(part ?? ''), 'utf8');
    return hash.digest('hex').slice(0, 12);
}

/**
 * Does this answer belong to this text?
 *
 * @returns {string|null} a reason to refuse, or null when it matches. An answer
 *   with no fingerprint at all is accepted: it may have been carried from a
 *   prompt built before this existed, and refusing it would be pedantry with a
 *   real cost — the person has already spent the call.
 */
export function fingerprintMismatch(expected, got) {
    if (!got || !expected || got === expected) return null;
    return `This answer was made from a different version of the text (${got} against ${expected} now). ` +
        `Something changed between building the prompt and pasting the answer, and quotes taken from the old ` +
        `version will not be found in the new one. Rebuild the prompt and ask again.`;
}
