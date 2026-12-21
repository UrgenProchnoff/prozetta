/* The card of the phase chosen on a book's map: what is next, its options, one main action. */

import { esc } from './core.js';
import { showError, clearError } from './notice.js';
import { t } from '../i18n.js';

/**
 * Every phase of a book has one of these, in either mode, laid out the same
 * way: the line that says what is next, the phase's own options, its errors,
 * one main button and Stop. What is rare or loses something goes into the ⋯
 * menu of the phase it belongs to, not beside the main button.
 *
 * @param {object} p
 *   title    the phase's name
 *   next     what to do next, one sentence; empty for none
 *   nextHtml HTML after it: a way to the phase it names
 *   body     the phase's own content, as HTML: what goes into the main action
 *   tail     what the phase has produced, as HTML, under the buttons: a long
 *            list of findings must not push the button that makes it out of sight
 *   primary  { label, disabled, title, reason, reasonHtml } — the main action;
 *            absent for none. `reason` says why it is disabled, beside it.
 *   stop     { disabled } — Stop, while the phase runs; absent for none
 *   menu     [{ action, label, danger, disabled }] — the ⋯ menu; empty for none
 */
export function phaseCardHtml(p) {
    const menu = p.menu?.length ? `<details class="menu">
            <summary class="menu-btn" title="${esc(t('phase.more'))}" aria-label="${esc(t('phase.more'))}">⋯</summary>
            <div class="menu-list" role="menu">${p.menu.map(m =>
                `<button type="button" role="menuitem" data-phase-menu="${esc(m.action)}" class="${m.danger ? 'danger' : ''}" ${m.disabled ? 'disabled' : ''}>${esc(m.label)}</button>`).join('')}</div>
        </details>` : '';
    return `<section class="card phase-card">
        <div class="phase-head">
            <h3 class="phase-title">${esc(p.title)}</h3>
            <span class="spacer"></span>
            ${menu}
        </div>
        ${p.next ? `<div class="phase-next">${esc(t('phase.next', { text: p.next }))}${p.nextHtml || ''}</div>` : ''}
        ${p.body ? `<div class="phase-body">${p.body}</div>` : ''}
        <div class="phase-error" hidden></div>
        ${p.primary || p.stop ? `<div class="phase-actions">
            ${p.primary?.disabled && (p.primary.reason || p.primary.reasonHtml)
                ? `<span class="phase-reason">${p.primary.reason ? esc(p.primary.reason) : ''}${p.primary.reasonHtml || ''}</span>` : ''}
            <span class="spacer"></span>
            ${p.primary ? `<button type="button" class="primary" data-phase-act="primary" ${p.primary.disabled ? 'disabled' : ''}
                ${p.primary.title ? `title="${esc(p.primary.title)}"` : ''}>▶ ${esc(p.primary.label)}</button>` : ''}
            ${p.stop ? `<button type="button" class="danger" data-phase-act="stop" ${p.stop.disabled ? 'disabled' : ''}>■ ${esc(t('phase.stop'))}</button>` : ''}
        </div>` : ''}
        ${p.tail ? `<div class="phase-tail">${p.tail}</div>` : ''}
    </section>`;
}

/**
 * Wire a card drawn into `el`. The handlers may be async; an error they throw
 * is shown in the card, under the phase's options, until the next attempt.
 *
 * @param {Element} el
 * @param {object} on  { primary(), stop(), menu(action) }
 */
export function wirePhaseCard(el, on) {
    const slot = el.querySelector('.phase-error');
    const run = async (fn, ...args) => {
        if (!fn) return;
        clearError(slot);
        try { await fn(...args); } catch (e) { showError(slot, e); }
    };
    el.querySelector('[data-phase-act="primary"]')?.addEventListener('click', () => run(on.primary));
    el.querySelector('[data-phase-act="stop"]')?.addEventListener('click', () => run(on.stop));
    el.querySelectorAll('[data-phase-menu]').forEach(b => b.addEventListener('click', () => {
        b.closest('details').open = false;
        run(on.menu, b.dataset.phaseMenu);
    }));
}

/**
 * A part of a phase card under its own small heading: how requests are sent,
 * the chat, the options, the requests themselves. Parts are spaced apart and
 * named, so a card that carries a lot still reads top to bottom. `panel`
 * sets one off on a ground of its own (the tabs of how requests are sent).
 * Nothing to show, no part.
 */
export function phaseSection(title, html, { panel = false } = {}) {
    if (!html || !String(html).trim()) return '';
    return `<section class="ph-sec${panel ? ' ph-sec-panel' : ''}">
        ${title ? `<h4 class="ph-sec-title">${esc(title)}</h4>` : ''}
        ${html}
    </section>`;
}

/** Facts about the state of a phase, one to a line: the chat, the last turn, what goes again. */
export function factsHtml(lines, { warn = [] } = {}) {
    const shown = lines.filter(Boolean);
    if (!shown.length) return '';
    return `<div class="ph-facts">${shown.map(l => `<div class="${warn.includes(l) ? 'chat-low' : ''}">${esc(l)}</div>`).join('')}</div>`;
}
