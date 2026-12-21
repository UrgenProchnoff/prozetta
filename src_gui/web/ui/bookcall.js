/* Carrying a whole-book call by hand: the box and the card, used by several screens. */

import { esc, api, toast, BOOK_STAGE_OF, STAGE_LABEL, fmtNum } from './core.js';
import { t } from '../i18n.js';

/**
 * The box that hands a prompt over and takes an answer back.
 *
 * One component for all three calls — the passport, the glossary review and the
 * review of the finished translation — because what differs between them is
 * which halves run, not how a person carries the middle.
 */
/** The build button, what it reports, and the box the answer is pasted into. */
function manualCallControls(variants) {
    return `<div class="rev-head" style="margin:10px 0">
            ${variants ? `<label class="cfg-freeonly"><input type="checkbox" data-bc="bilingual"> ${esc(t('rev.withOriginal'))}</label>` : ''}
            <button data-bc="build">${esc(t('rev.build'))}</button>
            <span data-bc="built" class="cfg-hint"></span>
        </div>
        <div data-bc="answer" hidden>
            <div class="cfg-hint">${esc(t('rev.pasteHint'))}</div>
            <input type="text" data-bc="model" placeholder="${esc(t('rev.modelPlaceholder'))}" style="margin:8px 0;max-width:280px">
            <textarea data-bc="text" rows="6" style="width:100%" placeholder="${esc(t('rev.pastePlaceholder'))}"></textarea>
            <button data-bc="accept" class="primary" style="margin-top:8px">${esc(t('rev.acceptAnswer'))}</button>
            <!-- A refusal here is a thing to work from: which line to open, what
                 is wrong with it, and the parser's own words to search for. It
                 used to be a toast — four seconds, unselectable, gone before a
                 line number could be read, let alone copied. -->
            <div data-bc="err" class="bc-error" hidden></div>
        </div>`;
}

/** Folded away on the monitor, where the pipeline is the thing being looked at. */
export function manualCallBox(kind, { variants = false, open = false } = {}) {
    return `<details class="usage-details bookcall" data-kind="${kind}"${open ? ' open' : ''}>
        <summary>${esc(t('rev.manualHeadingFor', { stage: t(STAGE_LABEL[BOOK_STAGE_OF[kind]] || 'rev.heading') }))}</summary>
        <div class="cfg-hint">${esc(t('rev.manualWhy'))}</div>
        ${manualCallControls(variants)}
    </details>`;
}

/**
 * A whole-book call as a thing of its own, for the pages that have no pipeline.
 *
 * On the monitor the API route is the pipeline's Start button and the manual one
 * sits beside it. The glossary and the passport have neither, so both routes are
 * gathered here: the same two doors, in a block that says which call it is and
 * what pressing either will do.
 */
export function bookCallCard(kind, { variants = false, runId = '' } = {}) {
    const stage = t(STAGE_LABEL[BOOK_STAGE_OF[kind]] || 'rev.heading');
    // `runId` hands the API button to a page that already knows how to run this
    // call — the glossary watches the job and refreshes itself without sending
    // anybody to the monitor and back, which is the whole point of running it
    // from there. Pages with no such machinery get the shared handler.
    const run = runId
        ? `<button id="${runId}" class="primary"></button><span id="${runId}-note" class="ask-note"></span>`
        : `<button data-bc="run" class="primary">${esc(t('bc.run'))}</button>`;
    return `<div class="card bookcall bookcall-card" data-kind="${kind}">
        <div class="title">${esc(t('bc.heading', { stage }))}</div>
        <div class="cfg-hint">${esc(t('bc.purpose.' + kind))}</div>
        <div class="rev-head" style="margin:10px 0">${run}</div>
        <div class="bc-manual">
            <div class="cfg-hint">${esc(t('rev.manualWhy'))}</div>
            ${manualCallControls(variants)}
        </div>
    </div>`;
}

/**
 * Wire every box on the page. Called after each render, so the listeners belong
 * to the elements now on screen.
 *
 * The fingerprint lives on the box for as long as the page does. Without it the
 * answer is still taken — a person who reloaded has already spent the call — but
 * nothing then notices that they edited three chunks in between and the quotes
 * have moved.
 */
export function wireBookCalls(prefix, onDone) {
    // The API route, where the card carries it. On the monitor this button does
    // not exist — there the pipeline's Start is the same door.
    document.querySelectorAll('.bookcall-card [data-bc="run"]').forEach(btn => {
        if (btn.dataset.wired) return;
        btn.dataset.wired = '1';
        const card = btn.closest('.bookcall');
        const stage = BOOK_STAGE_OF[card.dataset.kind];
        btn.addEventListener('click', async () => {
            btn.disabled = true;
            try {
                const res = await api('/api/run', { method: 'POST', body: { prefix, stage } });
                if (res && res.tooLarge) {
                    // The other door is in this very card, so it is pointed at
                    // rather than explained.
                    toast(t('mon.tooLargeForApi', {
                        stage: t(STAGE_LABEL[stage]), tokens: fmtNum(res.tokens), budget: fmtNum(res.budget),
                    }), 'error');
                    card.querySelector('[data-bc="build"]')?.focus();
                } else {
                    toast(t('bc.started'), 'ok');
                }
            } catch (e) {
                toast(e.message, 'error');
            }
            btn.disabled = false;
        });
    });

    document.querySelectorAll('.bookcall').forEach(box => {
        if (box.dataset.wired) return;
        box.dataset.wired = '1';
        const kind = box.dataset.kind;
        const q = (name) => box.querySelector(`[data-bc="${name}"]`);
        const url = (extra = '') =>
            `/api/projects/${encodeURIComponent(prefix)}/book-call/${kind}/prompt?original=${box.dataset.bilingual === '1' ? 1 : 0}${extra}`;

        q('build').addEventListener('click', async () => {
            box.dataset.bilingual = q('bilingual')?.checked ? '1' : '0';
            const built = q('built');
            q('build').disabled = true;
            built.textContent = t('rev.building');
            try {
                const res = await api(url());
                box.dataset.fingerprint = res.fingerprint;
                const mb = (res.chars / 1048576).toFixed(2);
                built.innerHTML = esc(t('rev.builtInfo', { tokens: fmtNum(res.tokens.total), mb }))
                    + ` <a class="btn" href="${url('&download=1')}">${esc(t('rev.download'))}</a>`
                    + ` <button data-bc="copy">${esc(t('rev.copy'))}</button>`;
                q('copy').addEventListener('click', async (e) => {
                    try {
                        await navigator.clipboard.writeText(res.text);
                        e.target.textContent = t('rev.copied');
                    } catch { toast(t('rev.copyFailed'), 'error'); }
                });
                q('answer').hidden = false;
                (res.warnings || []).forEach(w => toast(w, 'error'));
            } catch (e) {
                built.textContent = '';
                toast(t('common.error', { msg: e.message }), 'error');
            }
            q('build').disabled = false;
        });

        /**
         * Show a refusal where the answer is, and keep it there.
         *
         * A broken paste is repaired by a person with a text editor open, so the
         * panel says the line, the column and the line itself, and for the break
         * that happens most — a paragraph the model left without a field name —
         * what to do about it. The parser's own sentence stays at the bottom:
         * it is what a search engine understands.
         */
        function showError(err) {
            const box = q('err');
            const d = err?.data || {};
            const parts = [];
            if (d.code === 'bad_json') {
                parts.push(`<div class="bc-error-head">${esc(t('rev.err.badJson'))}</div>`);
                if (d.line) parts.push(`<div>${esc(t('rev.err.at', { line: d.line, column: d.column }))}</div>`);
                if (d.excerpt) parts.push(`<pre class="bc-error-line">${esc(d.excerpt)}</pre>`);
                if (d.hint === 'bare_string') parts.push(`<div>${esc(t('rev.err.hint.bareString'))}</div>`);
                parts.push(`<div class="bc-error-raw">${esc(err.message)}</div>`);
            } else if (d.code === 'no_json') {
                parts.push(`<div class="bc-error-head">${esc(t('rev.err.noJson'))}</div>`);
                parts.push(`<div class="bc-error-raw">${esc(err.message)}</div>`);
            } else {
                parts.push(`<div class="bc-error-head">${esc(err.message)}</div>`);
            }
            box.innerHTML = `<button class="bc-error-close" data-bc="err-close" title="${esc(t('rev.err.close'))}">✕</button>${parts.join('')}`;
            box.hidden = false;
        }

        q('err').addEventListener('click', (e) => {
            if (e.target.closest('[data-bc="err-close"]')) q('err').hidden = true;
        });

        q('accept').addEventListener('click', async (e) => {
            const text = q('text').value;
            if (!text.trim()) return;
            e.target.disabled = true;
            q('err').hidden = true;
            try {
                const res = await api(`/api/projects/${encodeURIComponent(prefix)}/book-call/${kind}/answer`, {
                    method: 'POST',
                    body: {
                        answer: text,
                        model: q('model').value,
                        fingerprint: box.dataset.fingerprint,
                        withOriginal: box.dataset.bilingual === '1',
                    },
                });
                toast(res.findings != null
                    ? t('rev.answerTaken', { n: res.findings, returned: res.returned })
                    : t('rev.answerTakenPlain'), 'ok');
                q('text').value = '';
                if (onDone) onDone();
            } catch (err) {
                showError(err);
            }
            e.target.disabled = false;
        });
    });
}
