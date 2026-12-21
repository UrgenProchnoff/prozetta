/* An error shown where the action was, kept until it is closed. */

import { esc } from './core.js';
import { t } from '../i18n.js';

/**
 * Show an error in `slot`, an element inside the card whose button failed.
 *
 * A toast is gone in four seconds and cannot be selected; an error that a
 * person has to act on — a line number to find, a message to search for — stays
 * here until they close it or try again (clearError).
 *
 * @param {Element} slot
 * @param {Error|string|object} what  an Error or a text, or the parts:
 *   { head, lines: [text…], pre: a quoted line, raw: the original message, quieter }
 */
export function showError(slot, what) {
    const e = typeof what === 'string' ? { head: what }
        : what instanceof Error ? { head: what.message }
        : what;
    slot.innerHTML = `<button type="button" class="error-box-close" title="${esc(t('common.close'))}">✕</button>
        <div class="error-box-head">${esc(e.head)}</div>
        ${(e.lines || []).map(l => `<div>${esc(l)}</div>`).join('')}
        ${e.pre ? `<pre class="error-box-pre">${esc(e.pre)}</pre>` : ''}
        ${e.raw ? `<div class="error-box-raw">${esc(e.raw)}</div>` : ''}`;
    slot.classList.add('error-box');
    slot.setAttribute('role', 'alert');
    slot.hidden = false;
    slot.querySelector('.error-box-close').addEventListener('click', () => clearError(slot));
}

/** Take the error away: closed, or the action is being tried again. */
export function clearError(slot) {
    slot.hidden = true;
    slot.innerHTML = '';
}
