/* A whole-book call to the large model: sent the way the book's tabs say, or carried by hand. */

import { esc, api, toast, fmtNum } from './core.js';
import { createDelivery } from './delivery.js';
import { exchangeHtml, wireExchange } from './exchange.js';
import { ask } from './dialog.js';
import { showError, clearError } from './notice.js';
import { t } from '../i18n.js';

/**
 * One whole-book call carried by hand — the passport, the narrator map, the
 * glossary or the translation review, the FB2 structure: its request built,
 * copied to a web console, its answer pasted back and put through the same
 * checks as an answer by API. The carrying itself is the exchange every
 * request carried by hand goes through (ui/exchange.js).
 *
 * It keeps the built request while the page lives, so a card drawn again
 * shows it again. The fingerprint goes back with the answer: without it the
 * answer is still taken, but nothing notices that chunks were edited between.
 *
 * @param {string} prefix
 * @param {string} kind     passport | povmap | glossary | translation | structure
 * @param {object} opts     variants (the translation review: with the original),
 *                          onChange() — draw the card again, onDone() — an answer was taken
 */
export function createBookCall(prefix, kind, { variants = false, onChange, onDone } = {}) {
    let built = null;          // GET .../prompt, with the original or not
    const url = (bilingual, extra = '') =>
        `/api/projects/${encodeURIComponent(prefix)}/book-call/${kind}/prompt?original=${bilingual ? 1 : 0}${extra}`;
    const id = name => `bc-${name}-${kind}`;

    function html() {
        const head = `<div class="chat-row">
                ${variants ? `<label class="cfg-freeonly"><input type="checkbox" id="${id('bilingual')}" data-keep ${built?.bilingual ? 'checked' : ''}> ${esc(t('rev.withOriginal'))}</label>` : ''}
                <span class="spacer"></span>
                ${built ? `<button type="button" data-bc-drop title="${esc(t('bc.dropTitle'))}">${esc(t('bc.drop'))}</button>` : ''}
                <button type="button" data-bc-build="${kind}">${esc(t(built ? 'chat.rebuild' : 'rev.build'))}</button>
            </div>
            <div class="bc-slot" hidden></div>`;
        const body = built ? exchangeHtml({
            id: `bc-${kind}`,
            hint: t('rev.pasteHint'),
            prompts: [{ label: t('bc.prompt'), size: t('rev.builtInfo', { tokens: fmtNum(built.tokens.total), mb: (built.chars / 1048576).toFixed(2) }),
                href: url(built.bilingual, '&download=1') }],
            fields: `<input type="text" id="${id('model')}" data-keep placeholder="${esc(t('rev.modelPlaceholder'))}" style="max-width:280px">`,
            saveLabel: t('rev.acceptAnswer'),
        }) : `<div class="cfg-hint">${esc(t('rev.manualWhy'))}</div>`;
        return `<div class="bookcall" data-kind="${kind}">${head}${body}</div>`;
    }

    /** Build the request. Throws what stops it, for the card to show. */
    async function build(root) {
        const bilingual = !!root?.querySelector('#' + id('bilingual'))?.checked;
        const res = await api(url(bilingual));
        built = { ...res, bilingual };
        (res.warnings || []).forEach(w => toast(w, 'error'));
        onChange?.();
    }

    /**
     * A refusal is a thing to work from: which line to open, what is wrong with
     * it, and the parser's own words to search for. The break that happens
     * most — a paragraph the model left without a field name — says what to do.
     */
    function refusal(err) {
        const d = err?.data || {};
        if (d.code === 'bad_json') {
            return { head: t('rev.err.badJson'),
                lines: [d.line ? t('rev.err.at', { line: d.line, column: d.column }) : '', d.hint === 'bare_string' ? t('rev.err.hint.bareString') : ''].filter(Boolean),
                pre: d.excerpt, raw: err.message };
        }
        if (d.code === 'no_json') return { head: t('rev.err.noJson'), raw: err.message };
        return err;
    }

    /** Wire the call drawn inside `root`; call after every drawing of it. */
    function wire(root) {
        const box = root.querySelector(`.bookcall[data-kind="${kind}"]`);
        if (!box) return;
        const slot = box.querySelector('.bc-slot');
        box.querySelector('[data-bc-build]').addEventListener('click', async (e) => {
            e.target.disabled = true;
            e.target.textContent = t('rev.building');
            clearError(slot);
            try { await build(box); } catch (err) { showError(slot, t('common.error', { msg: err.message })); }
            e.target.disabled = false;
        });
        // Nothing was written anywhere: only an answer already pasted would be lost.
        box.querySelector('[data-bc-drop]')?.addEventListener('click', async () => {
            const pasted = box.querySelector('[data-xc="answer"]')?.value.trim();
            if (pasted && !await ask({ text: t('bc.dropConfirm'), confirm: t('bc.drop'), danger: true })) return;
            built = null;
            onChange?.();
        });
        const ex = box.querySelector('.exchange');
        if (!ex) return;
        wireExchange(ex, {
            copy: async () => built.text,
            save: async (k, text) => {
                let res;
                try {
                    res = await api(`/api/projects/${encodeURIComponent(prefix)}/book-call/${kind}/answer`, {
                        method: 'POST',
                        body: { answer: text, model: box.querySelector('#' + id('model'))?.value || '',
                            fingerprint: built.fingerprint, withOriginal: built.bilingual },
                    });
                } catch (err) { throw refusal(err); }
                toast(res.findings != null ? t('rev.answerTaken', { n: res.findings, returned: res.returned }) : t('rev.answerTakenPlain'), 'ok');
                built = null;
                onDone?.();
                onChange?.();
            },
        });
    }

    return { html, wire, build: () => build(null), built: () => !!built };
}

/**
 * A whole-book call on a page that has no phase card — the glossary, the
 * passport, the book: its name and purpose, the book's tabs of how requests
 * are sent, and under them the button that sends it, or the request to
 * carry by hand.
 *
 * @param {string} prefix
 * @param {string} kind
 * @param {object} opts
 *   el          where it is drawn
 *   title       its name; purpose — one sentence on what it does
 *   variants    as createBookCall
 *   runLabel    the send button's name; runId — its id, for a page that updates it
 *   run(route)  send it ({ via, provider, model }); throws what stops it
 *   ready()     { ok, why } — whether it may be sent now, and why not
 *   onDone()    an answer carried by hand was taken
 *   afterDraw() the page's own touches, after each drawing
 */
export async function createBookCallPanel(prefix, kind, opts) {
    const { el } = opts;
    let chat = null;
    try { chat = await api(`/api/projects/${encodeURIComponent(prefix)}/chat`); } catch { /* the tabs go without */ }
    const delivery = createDelivery(prefix, { el, chat: () => chat, redraw: () => draw() });
    const call = createBookCall(prefix, kind, { variants: opts.variants, onChange: () => draw(), onDone: opts.onDone });

    function draw() {
        const keep = {};
        el.querySelectorAll('[data-keep]').forEach(i => { if (i.id) keep[i.id] = i.type === 'checkbox' ? i.checked : i.value; });
        const ready = opts.ready?.() || { ok: true };
        const why = delivery.problem() || (ready.ok ? '' : ready.why);
        el.innerHTML = `<div class="card bookcall-card">
            <div class="title">${esc(opts.title)}</div>
            ${opts.purpose ? `<div class="cfg-hint">${esc(opts.purpose)}</div>` : ''}
            ${delivery.html()}
            ${delivery.manual() ? call.html() : `<div class="chat-row">
                <span class="cfg-hint bc-why" ${opts.runId ? `id="${opts.runId}-note"` : ''}>${esc(why)}</span><span class="spacer"></span>
                <button type="button" class="primary" data-bc-run ${opts.runId ? `id="${opts.runId}"` : ''} ${why ? 'disabled' : ''}>${esc(opts.runLabel || t('bc.run'))}</button>
            </div>`}
            <div class="bc-run-slot" hidden></div>
        </div>`;
        for (const [id, v] of Object.entries(keep)) {
            const i = el.querySelector('#' + CSS.escape(id));
            if (i) { if (i.type === 'checkbox') i.checked = v; else if (v !== '') i.value = v; }
        }
        call.wire(el);
        el.querySelector('[data-bc-run]')?.addEventListener('click', async (e) => {
            const slot = el.querySelector('.bc-run-slot');
            clearError(slot);
            e.target.disabled = true;
            try { await opts.run(delivery.route()); } catch (err) { showError(slot, err); }
            e.target.disabled = !!(opts.ready && !opts.ready().ok);
        });
        opts.afterDraw?.();
    }

    draw();
    delivery.load();
    return { draw };
}
