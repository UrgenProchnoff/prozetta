/* Carrying requests to a model by hand: each one copied out, its answer pasted back. */

import { esc } from './core.js';
import { showError, clearError } from './notice.js';
import { t } from '../i18n.js';

/**
 * One component for every request a person carries by hand: the whole-book
 * calls, the chat's preparation, its turns, the reference check and the
 * clean-up. What differs between them is how many requests there are and what
 * happens to the answers, not how a person carries them.
 *
 * Requests are answered in order: the first one without an answer takes the
 * paste. Fields a case needs besides the answer (the chat's size in the
 * console, the model's name) come in as `fields`, HTML of inputs.
 *
 * @param {object} x
 *   id        names its fields, so that a card drawn again keeps what was pasted
 *   hint      one sentence on where to carry them; optional
 *   prompts   [{ label, size, answered, stale, href, note, noteKind }] — href downloads
 *             the request; note is a word about where it goes, noteKind 'warn' or 'ok'
 *   fields    HTML shown with the paste box; optional
 *   actions   HTML of buttons that build the request again or take it back, set
 *             apart from the one that saves the answer; optional
 *   saveLabel what the paste box's button says; "Save the answer" if not given
 *   apply     { label } — shown once every request has its answer; absent for none
 */
export function exchangeHtml(x) {
    const open = x.prompts.findIndex(p => !p.answered);
    const rows = x.prompts.map((p, k) => {
        const state = p.answered ? `<span class="badge b-success">${esc(t('chat.answered'))}</span>`
            : p.stale ? `<span class="badge b-blocked" title="${esc(t('chat.staleTitle'))}">${esc(t('chat.stale'))}</span>` : '';
        return `<div class="xc-row" data-k="${k}">
            <div class="xc-head">
                <strong>${esc(p.label || t('chat.promptN', { n: k + 1, total: x.prompts.length }))}</strong>
                ${p.size ? `<span class="cfg-hint">${esc(p.size)}</span>` : ''} ${state}
                ${p.note ? `<span class="badge ${p.noteKind === 'warn' ? 'b-blocked' : 'b-success'}">${esc(p.note)}</span>` : ''}
                <span class="spacer"></span>
                <button type="button" data-xc="copy">${esc(t('rev.copy'))}</button>
                ${p.href ? `<a class="btn" href="${esc(p.href)}">${esc(t('rev.download'))}</a>` : ''}
            </div>
            ${k === open ? `<textarea data-xc="answer" id="${esc(x.id || 'xc')}-answer-${k}" data-keep rows="5" placeholder="${esc(t('chat.pasteAnswer'))}"></textarea>
                ${x.fields ? `<div class="xc-fields">${x.fields}</div>` : ''}
                <div class="xc-actions">${x.actions || ''}<span class="spacer"></span>
                    <button type="button" class="primary" data-xc="save">${esc(x.saveLabel || t('chat.saveAnswer'))}</button></div>` : ''}
        </div>`;
    }).join('');
    return `<div class="exchange" data-id="${esc(x.id || 'xc')}">
        ${x.hint ? `<div class="cfg-hint">${esc(x.hint)}</div>` : ''}
        ${rows}
        <div class="xc-error" hidden></div>
        ${open < 0 && (x.apply || x.actions) ? `<div class="xc-actions">${x.actions || ''}<span class="spacer"></span>
            ${x.apply ? `<button type="button" class="primary" data-xc="apply">${esc(x.apply.label)}</button>` : ''}</div>` : ''}
    </div>`;
}

/**
 * Wire an exchange drawn into `el`. A refused answer is shown in place and
 * the pasted text stays, to be mended.
 *
 * @param {Element} el
 * @param {object} on
 *   copy(k)          the text of request k (a promise)
 *   save(k, text)    take the answer to request k; throws to refuse it
 *   apply()          once all are answered
 */
export function wireExchange(el, on) {
    const slot = el.querySelector('.xc-error');
    el.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-xc]');
        if (!btn) return;
        const row = btn.closest('.xc-row');
        const k = row ? Number(row.dataset.k) : -1;
        clearError(slot);
        btn.disabled = true;
        try {
            if (btn.dataset.xc === 'copy') {
                await navigator.clipboard.writeText(await on.copy(k));
                btn.textContent = t('rev.copied');
            } else if (btn.dataset.xc === 'save') {
                const area = row.querySelector('[data-xc="answer"]');
                if (area.value.trim()) await on.save(k, area.value);
            } else if (btn.dataset.xc === 'apply') {
                await on.apply();
            }
        } catch (err) {
            showError(slot, err);
        }
        btn.disabled = false;
    });
}
