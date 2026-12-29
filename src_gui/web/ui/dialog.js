/* Questions before an action, in the page's own dialog rather than the browser's. */

import { esc } from './core.js';
import { t } from '../i18n.js';

/**
 * Open a modal and settle when it closes. Escape and "Cancel" close it with
 * nothing; the confirming button with "ok". A destructive question starts on
 * "Cancel", so that Enter does not delete anything.
 */
function open({ title, text, fields = [], choices = [], confirm, cancel, danger }) {
    return new Promise(resolve => {
        const d = document.createElement('dialog');
        d.className = choices.length ? 'dlg dlg-wide' : 'dlg';
        d.innerHTML = `<form method="dialog">
            ${title ? `<div class="dlg-title">${esc(title)}</div>` : ''}
            ${text ? `<div class="dlg-text">${esc(text)}</div>` : ''}
            ${fields.map((f, k) => `<label class="dlg-field">${esc(f.label || '')}
                <input name="f${k}" type="text" value="${esc(f.value || '')}" placeholder="${esc(f.placeholder || '')}"
                    ${f.required ? 'required' : ''} ${k === 0 ? 'autofocus' : ''}></label>`).join('')}
            ${choices.length ? `<div class="dlg-choices">${choices.map((c, k) => `<div class="dlg-choice">
                <label><input type="checkbox" name="c${k}" ${c.checked ? 'checked' : ''}> <span>${esc(c.label)}</span></label>
                ${c.options.length > 1 ? `<select name="o${k}">${c.options.map(o => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join('')}</select>`
                    : `<span class="cfg-hint">${esc(c.options[0].label)}</span>`}
            </div>`).join('')}</div>` : ''}
            <div class="dlg-actions">
                <button value="cancel" formnovalidate ${danger && !fields.length ? 'autofocus' : ''}>${esc(cancel || t('dlg.cancel'))}</button>
                <button value="ok" class="${danger ? 'danger' : 'primary'}" ${!danger && !fields.length ? 'autofocus' : ''}>${esc(confirm || t('dlg.ok'))}</button>
            </div>
        </form>`;
        d.addEventListener('close', () => {
            const ok = d.returnValue === 'ok';
            const values = fields.map((f, k) => d.querySelector(`[name="f${k}"]`).value.trim());
            const picked = choices.map((c, k) => d.querySelector(`[name="c${k}"]`).checked
                ? (d.querySelector(`[name="o${k}"]`)?.value ?? c.options[0].value) : null);
            d.remove();
            resolve({ ok, values, picked });
        });
        document.body.append(d);
        d.showModal();
    });
}

/**
 * Ask before an action; true when the person agrees.
 *
 * @param {string|object} q  the question, or { text, title, confirm, cancel, danger }:
 *   `confirm` names the action ("Delete", not "OK"); `danger` marks one that loses something.
 */
export async function ask(q) {
    return (await open(typeof q === 'string' ? { text: q } : q)).ok;
}

/**
 * Ask for a few short values; their trimmed texts in order, or null if cancelled.
 *
 * @param {object} q  { text, title, confirm, fields: [{ label, value, placeholder, required }] }
 */
export async function askFields(q) {
    const r = await open(q);
    return r.ok ? r.values : null;
}

/**
 * Ask which of several things to do: for each, the value of its chosen option,
 * or null if it was left unticked; null for the lot if cancelled.
 *
 * @param {object} q  { text, title, confirm, cancel, choices: [{ label, checked, options: [{ value, label }] }] }
 */
export async function askChoices(q) {
    const r = await open(q);
    return r.ok ? r.picked : null;
}
