/**
 * Where a project's files live.
 *
 * One folder per book under `projects/`, holding everything the pipeline
 * produces about it. The prefix names the folder rather than every file inside
 * it, so a book called "Ryuker_The_hacker_and_the_antst" stops appearing in
 * thirty-five filenames.
 *
 * This module exists because the answer used to be given in two places — the
 * state manager and the GUI server — and they drifted. Deleting a project meant
 * listing its files by hand, and that list was twice found incomplete: once
 * missing the passport, once the glossary review. A directory cannot be
 * forgotten the way an entry in a list can.
 *
 * The source text and the finished translation are deliberately not here. They
 * live in `txt/`, where a person puts books in and takes translations out;
 * `projects/` is for what only the machine reads.
 */

import fs from 'fs';
import path from 'path';

export const PROJECTS_DIR = 'projects';

/** The folder holding everything about one book. */
export function projectDir(workDir, prefix) {
    return path.join(workDir, PROJECTS_DIR, prefix);
}

/**
 * Every path the pipeline writes for a project.
 *
 * @returns {{dir: string, state: string, glossary: string, passport: string,
 *            review: string, translationReview: string, reviewRounds: string, log: string,
 *            cover: (ext: string) => string}}
 */
export function projectPaths(workDir, prefix) {
    const dir = projectDir(workDir, prefix);
    return {
        dir,
        state: path.join(dir, 'state.json'),
        glossary: path.join(dir, 'glossary.json'),
        passport: path.join(dir, 'passport.json'),
        review: path.join(dir, 'glossary_review.json'),
        translationReview: path.join(dir, 'translation_review.json'),
        // Reviews replaced by a later one, with the decisions made on them.
        reviewRounds: path.join(dir, 'reviews'),
        structure: path.join(dir, 'structure.json'),
        // Translation in batches (core/batch_turns.js): the session, and the
        // turns and answers a person carries to and from a chat.
        batch: path.join(dir, 'batch.json'),
        batchDir: path.join(dir, 'batch'),
        log: path.join(dir, 'run.log'),
        cover: (ext) => path.join(dir, `cover.${ext}`),
    };
}

export const MODES = ['chat', 'chunks'];

/**
 * The project's mode: 'chat' (docs/CHAT.*) or 'chunks' (the pipeline). A project
 * made before modes existed has none recorded: it is a chat project if the chat
 * tools have worked on it, otherwise the pipeline's.
 */
export function projectMode(workDir, prefix, metadata) {
    if (MODES.includes(metadata?.mode)) return metadata.mode;
    const p = projectPaths(workDir, prefix);
    return fs.existsSync(path.join(p.dir, 'prep')) || fs.existsSync(p.batch) ? 'chat' : 'chunks';
}

/**
 * The name of the file a project's translation is exported to, in `txt/`.
 *
 * Normally <prefix>_<suffix>.<ext>. A language clone carries the suffix in its
 * prefix already — "book_de" is book.txt translated into German — so it exports
 * to book_de.txt rather than book_de_de.txt.
 *
 * Only a clone. The shortcut used to be taken for any prefix ending in
 * _<suffix>, and a book called Foo_rus.txt, translated with the suffix "rus",
 * exported to Foo_rus.txt: over its own source. The CLI and the server each
 * held a copy of the rule, which is why it lives here now.
 *
 * @param {{suffix: string, clone?: boolean}} project
 */
export function exportFileName(prefix, { suffix, clone = false }, ext = 'txt') {
    if (clone && prefix.endsWith(`_${suffix}`)) return `${prefix}.${ext}`;
    return `${prefix}_${suffix}.${ext}`;
}

/** Create the folder if it is not there yet. Safe to call repeatedly. */
export function ensureProjectDir(workDir, prefix) {
    const dir = projectDir(workDir, prefix);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
}

/**
 * Projects that exist, by prefix.
 *
 * A folder counts only once it holds a state file: a directory left behind by a
 * half-finished delete, or created by hand, is not a project and should not
 * appear in a list of them.
 */
export function listProjects(workDir) {
    const root = path.join(workDir, PROJECTS_DIR);
    if (!fs.existsSync(root)) return [];
    return fs.readdirSync(root, { withFileTypes: true })
        .filter(e => e.isDirectory())
        .map(e => e.name)
        .filter(name => fs.existsSync(path.join(root, name, 'state.json')));
}
