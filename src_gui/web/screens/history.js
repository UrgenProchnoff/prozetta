/* The book's history of changes. */

import { app, esc, api, toast, fmtDate, fmtNum, setCrumbs, crumbBook, crumbHome, setBookTabs, setHelp } from '../ui/core.js';
import { t } from '../i18n.js';
import { ask } from '../ui/dialog.js';

/**
 * Everything that has changed the book, newest first.
 *
 * The chunk pages have held this all along, one chunk at a time — which answers
 * "what happened here" and never "what happened last night". A replace across
 * four chunks was four separate records in four places nobody would think to
 * open.
 *
 * Checks are left out. They record a score against a text they did not touch,
 * and there are more of them than there are changes; listed together the changes
 * would be the minority of their own list.
 */
export async function renderHistory(prefix, params = new URLSearchParams()) {
    setCrumbs(`${crumbHome()} / ${crumbBook(prefix)}`);
    setBookTabs(prefix, 'history');
    setHelp('history');
    app.innerHTML = `<div class="loading">${esc(t('common.loading'))}</div>`;

    let shown = [];
    let total = 0;
    let all = 0;
    let kinds = {};
    // In the URL, so a filtered view is a place that can be returned to and
    // reloaded — and so that loading the next sixty asks for the same subset.
    let picked = new Set(String(params.get('kind') || '').split(',').filter(Boolean));

    /** A step's name, without the attempt number the loop appends to it. */
    const stepName = (step) => t(`hist.step.${String(step).replace(/_\d+$/, '')}`);

    function rowHtml(row) {
        const many = row.chunks.length > 1;
        const where = many
            ? t('hist.chunks', { n: row.chunks.length })
            : t('hist.chunk', { n: row.chunks[0].chunk + 1 });
        const size = row.chars > 0 ? `+${fmtNum(row.chars)}` : row.chars < 0 ? `−${fmtNum(-row.chars)}` : '±0';
        const what = row.replaced
            ? t('hist.replaced', { from: row.replaced.from, to: row.replaced.to })
            : row.undid ? t('hist.undid', { step: stepName(row.undid.step) }) : '';
        return `<div class="hist-row" data-where="${esc(JSON.stringify(row.chunks))}" ${row.batch ? `data-batch="${esc(row.batch)}"` : ''}>
            <div class="hist-line">
                <span class="hist-when">${esc(fmtDate(row.timestamp))}</span>
                <a class="hist-where" href="#/chunk/${encodeURIComponent(prefix)}/${row.chunks[0].chunk}">${esc(where)}</a>
                <span class="badge">${esc(stepName(row.step))}</span>
                <span class="hist-size">${esc(size)}</span>
                ${what ? `<span class="hist-what">${esc(what)}</span>` : ''}
                <span class="spacer"></span>
                <button data-h="show">${esc(t('hist.preview'))}</button>
                <button data-h="revert" class="danger">${esc(t('hist.revert'))}</button>
            </div>
            <div class="hist-diff" hidden></div>
        </div>`;
    }

    function paint() {
        app.innerHTML = `
            <div class="toolbar">
                <h2 style="margin:0">${esc(t('hist.heading'))}: ${esc(prefix)}</h2>
                <span class="badge">${esc(picked.size
                    ? t('hist.totalFiltered', { n: fmtNum(total), all: fmtNum(all) })
                    : t('hist.total', { n: fmtNum(total) }))}</span>
            </div>
            <div class="cfg-hint">${esc(t('hist.explain'))}</div>
            <div class="hist-kinds">
                <button data-kind="" class="${picked.size ? '' : 'primary'}">${esc(t('hist.kindAll', { n: fmtNum(all) }))}</button>
                ${Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([kind, n]) =>
                    `<button data-kind="${esc(kind)}" class="${picked.has(kind) ? 'primary' : ''}">${esc(stepName(kind))} ${fmtNum(n)}</button>`).join('')}
            </div>
            <div id="h-rows">${shown.map(rowHtml).join('') || `<div class="cfg-hint">${esc(t('hist.empty'))}</div>`}</div>
            ${shown.length < total ? `<button id="h-more">${esc(t('hist.more', { n: fmtNum(total - shown.length) }))}</button>` : ''}`;

        wireRows();
        document.getElementById('h-more')?.addEventListener('click', () => load(shown.length));

        app.querySelector('.hist-kinds').addEventListener('click', (e) => {
            const btn = e.target.closest('[data-kind]');
            if (!btn) return;
            const kind = btn.dataset.kind;
            // Kinds add up rather than replace one another — "by hand" and
            // "replace" together is the useful question "what did I do", and it
            // is not answerable one kind at a time. The all button clears.
            if (!kind) picked.clear();
            else if (picked.has(kind)) picked.delete(kind);
            else picked.add(kind);
            const query = [...picked].join(',');
            location.hash = `#/history/${encodeURIComponent(prefix)}${query ? `?kind=${encodeURIComponent(query)}` : ''}`;
        });
    }

    async function load(offset) {
        try {
            const query = new URLSearchParams({ offset, limit: 60 });
            if (picked.size) query.set('kind', [...picked].join(','));
            const r = await api(`/api/projects/${encodeURIComponent(prefix)}/history?${query}`);
            total = r.total;
            all = r.all;
            kinds = r.kinds;
            shown = offset ? shown.concat(r.rows) : r.rows;
            paint();
        } catch (e) {
            app.innerHTML = `<div class="loading">${esc(t('common.error', { msg: e.message }))}</div>`;
        }
    }

    await load(0);

    // On #h-rows, which paint() rebuilds, and not on the page container, which
    // lives as long as the tab does. Hung there, a handler was added on every
    // visit and removed on none: two of them turned one click into open-then-
    // close, so the diff worked on odd visits and did nothing on even ones —
    // which is exactly the "sometimes it opens" it was reported as.
    function wireRows() {
        document.getElementById('h-rows')?.addEventListener('click', onRowClick);
    }

    async function onRowClick(e) {
        const btn = e.target.closest('[data-h]');
        if (!btn) return;
        const row = btn.closest('.hist-row');
        const where = JSON.parse(row.dataset.where);
        const batch = row.dataset.batch;

        if (btn.dataset.h === 'show') {
            const box = row.querySelector('.hist-diff');
            if (!box.hidden) { box.hidden = true; return; }
            box.hidden = false;
            box.innerHTML = `<div class="loading">${esc(t('common.loading'))}</div>`;
            const paintRuns = (runs) => runs.map(run => run.op === 'gap'
                ? `<span class="d-gap">${esc(t('hist.gap', { n: fmtNum(run.chars) }))}</span>`
                : `<span class="d-${run.op}">${esc(run.text)}</span>`).join('');
            try {
                // One action across four chunks is four diffs, each named. Shown
                // as one, the reader would be looking at a quarter of what the
                // Undo button beside it is about to change.
                const parts = await Promise.all(where.map(w =>
                    api(`/api/projects/${encodeURIComponent(prefix)}/history/diff?chunk=${w.chunk}&at=${w.at}`)));
                box.innerHTML = parts.map((d, k) => (where.length > 1
                    ? `<div class="d-head">${esc(t('hist.chunk', { n: where[k].chunk + 1 }))}</div>` : '')
                    + paintRuns(d.runs)).join('');
            } catch (err) { box.textContent = t('common.error', { msg: err.message }); }
            return;
        }

        // A replace is one action however many chunks it reached, and taking it
        // back one chunk at a time would be four confirmations for one mistake.
        const many = row.querySelector('.hist-where').textContent;
        if (!await ask({ text: t('hist.revertConfirm', { what: many }), confirm: t('hist.revert') })) return;
        btn.disabled = true;
        try {
            await api(`/api/projects/${encodeURIComponent(prefix)}/history/revert`, {
                method: 'POST',
                body: batch ? { batch } : { chunk: where[0].chunk, at: where[0].at },
            });
            toast(t('hist.reverted'), 'ok');
            await load(0);
        } catch (err) {
            btn.disabled = false;
            toast(t('common.error', { msg: err.message }), 'error');
        }
    }
}
