/* The chunk view: one chunk's editor. */

import { app, esc, findingQuote, api, toast, fmtDate, statusLabel, fmtNum, setCrumbs, crumbBook, crumbHome, setBookTabs, setHelp } from '../ui/core.js';
import { setCleanup } from '../ui/router.js';
import { t } from '../i18n.js';
import { ask } from '../ui/dialog.js';

export async function renderChunk(prefix, i, params = new URLSearchParams()) {
    const focusKey = params.get('finding') || '';
    setCrumbs(`${crumbHome()} / ${crumbBook(prefix)} / ${esc(t('chunk.crumb', { n: i + 1 }))}`);
    setBookTabs(prefix);
    setHelp('chunk');
    app.innerHTML = `<div class="loading">${esc(t('common.loading'))}</div>`;

    let data;
    try { data = await api(`/api/projects/${encodeURIComponent(prefix)}/chunks/${i}`); }
    catch (e) { app.innerHTML = `<div class="loading">${esc(t('common.error', { msg: e.message }))}</div>`; return; }

    const { chunk, total, byChunk } = data;
    const status = chunk.translation_status === 'success' ? 'success'
        : chunk.translation_status === 'failed_best_effort' ? 'best_effort'
        : chunk.translation_status === 'blocked' ? 'blocked'
        : (chunk.history?.length ? 'in_progress' : 'pending');

    const extracted = chunk.extraction_status === 'success' || Array.isArray(chunk.extracted_terms);
    const nTerms = Array.isArray(chunk.extracted_terms) ? chunk.extracted_terms.length : null;

    const history = (chunk.history || []).slice().reverse();

    const historyHtml = history.map(h => {
        const stepType = h.step.startsWith('check') ? 'check'
            : h.step.startsWith('fix') ? 'fix'
            : h.step.startsWith('redraft') ? 'redraft'
            : h.step === 'advice_fix' ? 'advice'
            : h.step === 'replace' || h.step === 'revert' || h.step === 'manual_edit' ? 'hand'
            : 'draft';
        const r = h.result;
        const pills = r ? `
            <span class="score-pill">${esc(t('chunk.scorePill', { v: r.score ?? '?' }))}</span>
            <span class="score-pill">${esc(t('chunk.likePill', { v: r.like ?? '?' }))}</span>
            <span class="score-pill">${esc(t('chunk.errPill', { v: r.error ?? '?' }))}</span>` : '';

        // Why the step happened, in its own words. A fix on advice used to be a
        // line reading "advice_fix" and a changed paragraph, and what the change
        // had been asked to achieve could only be guessed at from the change —
        // which is the one thing a reader cannot check it against. The instruction
        // is stored; it was simply never shown.
        const why = h.step === 'advice_fix' && h.advice
            ? { label: t('chunk.histAdvice', { n: (h.keys || []).length || 1 }), text: h.advice }
            : h.step === 'replace' && h.replaced
                ? { label: t('chunk.histReplace', { n: h.replaced.n }), text: `«${h.replaced.from}» → «${h.replaced.to || ''}»` }
                : h.step === 'revert' && h.undid
                    ? { label: t('chunk.histRevert'), text: `${h.undid.step} · ${fmtDate(h.undid.at)}` }
                    : null;

        const body = [
            r?.comment ? t('chunk.editorLabel', { comment: r.comment }) : '',
            h.translator_comment ? t('chunk.translatorLabel', { comment: h.translator_comment }) : ''
        ].filter(Boolean).join('\n');
        return `<details class="history-item">
            <summary>
                <span class="step ${stepType}">${esc(h.step)}</span>
                ${pills}
                ${why ? `<span class="step-why">${esc(why.label)}</span>` : ''}
                <span class="ts">${fmtDate(h.timestamp)}</span>
            </summary>
            <div class="body">${why ? `<div class="hist-why">${esc(why.text)}</div>` : ''}${body ? `<div class="comment">${esc(body)}</div>` : ''}${h.text ? `\n${esc(h.text)}` : ''}</div>
        </details>`;
    }).join('');

    // What the whole-book review said about this chunk. It used to say it only on
    // the monitor, which meant reading the complaint on one page and looking for
    // the sentence on another.
    const findings = data.findings || [];
    const findingsHtml = findings.length ? `<div class="chunk-findings">
        <div class="cfg-hint">${esc(t('chunk.findings', { n: findings.length }))}</div>
        ${findings.map(f => `<div class="cf-item${f.key === focusKey ? ' cf-focus' : ''}" data-key="${esc(f.key)}">
            <div class="rev-head">
                <span class="badge b-${f.scope === 'chunk' ? 'best_effort' : 'disputed'}">${esc(t('rev.scope.' + f.scope))}</span>
                <span class="rev-issue">${esc(f.issue)}</span>
                ${f.queued ? `<span class="badge b-success">${esc(t('rev.queuedBadge'))}</span>` : ''}
                <span class="spacer"></span>
                ${f.start === undefined ? `<span class="cfg-hint">${esc(t('chunk.quoteGone'))}</span>`
                    : `<button data-cf="show" data-start="${f.start}" data-end="${f.end}">${esc(t('chunk.showQuote'))}</button>`}
            </div>
            ${findingQuote(f)}
            <div class="rev-problem">${esc(f.problem)}</div>
            ${f.advice ? `<div class="rev-advice">→ ${esc(f.advice)}</div>` : ''}
        </div>`).join('')}
    </div>` : '';

    app.innerHTML = `
        <div class="toolbar">
            <a class="btn" href="${i <= 0 ? `#/monitor/${encodeURIComponent(prefix)}` : `#/chunk/${encodeURIComponent(prefix)}/${i - 1}`}">${i <= 0 ? `← ${esc(t('mon.heading'))}` : `← ${i}`}</a>
            <h2 style="margin:0">${esc(t('chunk.heading', { i: i + 1, total }))}</h2>
            ${i >= total - 1 ? '' : `<a class="btn" href="#/chunk/${encodeURIComponent(prefix)}/${i + 1}">${i + 2} →</a>`}
            <span class="badge b-${status}">${esc(statusLabel(status))}</span>
            ${chunk.dispute ? `<span class="badge b-disputed">${esc(t('chunk.disputedBadge'))}</span>` : ''}
            <span class="badge">${esc(t('chunk.tokens', { n: chunk.tokens ?? '?' }))}</span>
            ${byChunk ? `<span class="badge" title="${esc(t('chunk.termsTitle'))}">${extracted ? esc(t('chunk.termsExtracted', { n: nTerms ?? '✓' })) : esc(t('chunk.termsNot'))}</span>` : ''}
            <button id="c-find" title="${esc(t('chunk.findTitle'))}">${esc(t('chunk.find'))}</button>
            ${chunk.translation ? `<button id="c-advice" title="${esc(t('man.chunkTitle'))}">${esc(t('man.chunkButton'))}</button>` : ''}
            <button id="c-toggle-orig" title="${esc(t('chunk.toggleTitle'))}"></button>
            <label class="cs-opt" id="c-sync-wrap" title="${esc(t('chunk.syncScrollTitle'))}"><input type="checkbox" id="c-sync"> ${esc(t('chunk.syncScroll'))}</label>
            <span class="font-ctl">
                <button id="c-font-dec" title="${esc(t('chunk.fontSmaller'))}">A−</button>
                <button id="c-font-size" class="font-size-label"></button>
                <button id="c-font-inc" title="${esc(t('chunk.fontLarger'))}">A+</button>
            </span>
            <span class="spacer"></span>
            <button id="c-save">${esc(t('common.save'))}</button>
            <button id="c-approve" class="primary">${esc(t('chunk.approve'))}</button>
            <button id="c-reset" class="danger">${esc(t('chunk.reset'))}</button>
        </div>
        <div class="chunk-search" id="c-search" hidden>
            <div class="rev-head">
                <input id="cs-q" type="search" placeholder="${esc(t('chunk.findPlaceholder'))}" value="${esc(params.get('q') || '')}">
                <select id="cs-field">
                    <option value="translation">${esc(t('chunk.findInTranslation'))}</option>
                    <option value="original">${esc(t('chunk.findInOriginal'))}</option>
                    <option value="both">${esc(t('chunk.findInBoth'))}</option>
                </select>
                <label class="cs-opt"><input type="checkbox" id="cs-whole"> ${esc(t('chunk.findWhole'))}</label>
                <label class="cs-opt"><input type="checkbox" id="cs-case"> ${esc(t('chunk.findCase'))}</label>
                <span class="spacer"></span>
                <span class="cfg-hint" id="cs-count"></span>
            </div>
            <div class="rev-head" style="margin-top:8px">
                <input id="cs-to" type="text" placeholder="${esc(t('chunk.replacePlaceholder'))}">
                <button id="cs-all">${esc(t('chunk.replaceAll'))}</button>
                <label class="cs-opt"><input type="checkbox" id="cs-empty"> ${esc(t('chunk.replaceEmptyOk'))}</label>
                <span class="cfg-hint">${esc(t('chunk.replaceScope'))}</span>
            </div>
            <div id="cs-hits"></div>
        </div>
        <div class="chunk-search" id="c-advice-box" hidden>
            <div class="cfg-hint">${esc(t('man.chunkHint'))}</div>
            <div class="man-form">
                <textarea id="ca-advice" rows="3" placeholder="${esc(t('man.advice'))}"></textarea>
                <input id="ca-quote" type="text" placeholder="${esc(t('man.quote'))}">
                <div class="man-row">
                    <input id="ca-chunks" type="text" placeholder="${esc(t('man.alsoChunks'))}">
                    <input id="ca-search" type="text" placeholder="${esc(t('man.search'))}">
                    <select id="ca-where">
                        <option value="translation">${esc(t('man.where.translation'))}</option>
                        <option value="original">${esc(t('man.where.original'))}</option>
                    </select>
                </div>
                <div class="man-row">
                    <button id="ca-preview">${esc(t('man.preview'))}</button>
                    <button id="ca-add" class="primary">${esc(t('man.add'))}</button>
                    <span id="ca-result" class="cfg-hint"></span>
                </div>
            </div>
            <div id="ca-queue"></div>
        </div>
        ${findingsHtml}
        ${chunk.dispute ? `<div class="dispute-note">${esc(t('chunk.disputeExplain', { reason: chunk.dispute.reason || '?' }))}</div>` : ''}
        ${status === 'blocked' ? `<div class="blocked-note">${esc(t('chunk.blockedExplain', { model: chunk.translation_blocked_by || '?' }))}</div>` : ''}
        <div class="panes" id="c-panes">
            <div class="pane" id="c-pane-orig">
                <h4>${esc(t('chunk.original'))}</h4>
                <div class="original-text">${esc(chunk.original)}</div>
            </div>
            <div class="pane">
                <h4>${esc(t('chunk.translationEditable'))}</h4>
                <textarea id="c-translation">${esc(chunk.translation || '')}</textarea>
            </div>
        </div>
        <h3>${esc(t('chunk.history', { n: history.length }))}</h3>
        ${historyHtml || `<p class="loading">${esc(t('chunk.historyEmpty'))}</p>`}
    `;

    const ta = document.getElementById('c-translation');

    /**
     * Put the quote under the reader's eye and the cursor.
     *
     * A selection rather than a highlight, because the translation lives in a
     * textarea: markup cannot go inside one, and a selection is the better
     * answer anyway — it leaves the cursor on the words being complained about,
     * ready to be typed over.
     *
     * The scroll is measured, not guessed. A mirror div with the textarea's own
     * font and width is filled with the text up to the quote, and its height is
     * where the quote begins; line counting would be wrong wherever a line
     * wraps, which in prose is nearly everywhere. The mirror is read and thrown
     * away without the textarea being touched — the trick of assigning .value to
     * force a scroll would take the editor's undo history with it.
     */
    function showQuote(start, end) {
        const style = getComputedStyle(ta);
        const mirror = document.createElement('div');
        for (const prop of ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing',
            'padding', 'border', 'whiteSpace', 'wordBreak', 'boxSizing']) {
            mirror.style[prop] = style[prop];
        }
        mirror.style.cssText += ';position:absolute;visibility:hidden;top:0;left:-9999px;height:auto;';
        mirror.style.width = style.width;
        mirror.style.whiteSpace = 'pre-wrap';
        mirror.textContent = ta.value.slice(0, start);
        document.body.appendChild(mirror);
        const above = mirror.offsetHeight;
        mirror.remove();

        ta.focus();
        ta.setSelectionRange(start, end);
        // A third of the way down rather than at the very top: a sentence with
        // nothing above it reads as the start of something, and the reason it
        // was flagged is usually in what came before.
        ta.scrollTop = Math.max(0, above - ta.clientHeight / 3);
    }

    /**
     * The same, for the original — which is a div, so it really can be marked.
     *
     * Rebuilt rather than wrapped in place, because the pane holds one text node
     * and a range inside it has no element to give a class to. Escaped in three
     * pieces for the same reason it was escaped in one.
     */
    function markInOriginal(start, end) {
        const pane = document.querySelector('.original-text');
        if (!pane) return;
        const text = chunk.original || '';
        pane.innerHTML = esc(text.slice(0, start)) + '<mark>' + esc(text.slice(start, end)) + '</mark>' + esc(text.slice(end));
        document.getElementById('c-panes')?.classList.remove('hide-original');
        pane.querySelector('mark')?.scrollIntoView({ block: 'center' });
    }

    app.querySelector('.chunk-findings')?.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-cf="show"]');
        if (!btn) return;
        app.querySelectorAll('.cf-item').forEach(el => el.classList.toggle('cf-focus', el.contains(btn)));
        showQuote(Number(btn.dataset.start), Number(btn.dataset.end));
    });

    // --- Search across every chunk ---
    //
    // The whole search lives in the URL: the words, the options, and which hit
    // is being looked at. Clicking a hit in chunk 84 is a navigation, and a
    // navigation that forgot the search would leave the reader retyping it to
    // see the next one — which is the whole of what this tool is for.
    const panel = document.getElementById('c-search');
    const qBox = document.getElementById('cs-q');
    const fieldBox = document.getElementById('cs-field');
    const wholeBox = document.getElementById('cs-whole');
    const caseBox = document.getElementById('cs-case');
    const hitsBox = document.getElementById('cs-hits');
    const countBox = document.getElementById('cs-count');
    fieldBox.value = params.get('fl') || 'translation';
    wholeBox.checked = params.get('w') === '1';
    caseBox.checked = params.get('cs') === '1';

    const searchQuery = () => ({
        q: qBox.value.trim(), fl: fieldBox.value,
        ...(wholeBox.checked ? { w: '1' } : {}), ...(caseBox.checked ? { cs: '1' } : {}),
    });

    const toBox = document.getElementById('cs-to');
    const emptyBox = document.getElementById('cs-empty');
    function openSearch(focusIt = true) {
        panel.hidden = false;
        if (focusIt) { qBox.focus(); qBox.select(); }
    }
    /**
     * Closing clears the permission to delete.
     *
     * Deliberately not in the URL with the other options, and deliberately not
     * remembered: it is a permission for the thing being done now, and a
     * permission that outlives the intention behind it is how an empty box
     * becomes an accident three searches later.
     */
    function closeSearch() {
        panel.hidden = true;
        emptyBox.checked = false;
        updateReplaceGate();
    }
    document.getElementById('c-find').addEventListener('click', () => {
        if (panel.hidden) openSearch(); else closeSearch();
    });

    /** An empty replacement deletes; the button says so by being shut until asked. */
    function updateReplaceGate() {
        const blocked = !toBox.value && !emptyBox.checked;
        for (const btn of [document.getElementById('cs-all'), ...hitsBox.querySelectorAll('.cs-rep')]) {
            if (!btn) continue;
            btn.disabled = blocked;
            btn.title = blocked ? t('chunk.replaceEmptyBlocked') : '';
        }
    }

    let searchTimer = null;
    async function runSearch() {
        const state = searchQuery();
        if (state.q.length < 2) { hitsBox.innerHTML = ''; countBox.textContent = ''; return; }
        countBox.textContent = t('common.loading');
        let r;
        try {
            r = await api(`/api/projects/${encodeURIComponent(prefix)}/search?`
                + new URLSearchParams({ q: state.q, field: state.fl, whole: state.w || '', case: state.cs || '' }));
        } catch (e) { countBox.textContent = t('common.error', { msg: e.message }); return; }

        const counts = { n: fmtNum(r.total), chunks: fmtNum(r.chunks), shown: fmtNum(r.hits.length) };
        countBox.textContent = !r.total ? t('chunk.findNone')
            : r.capped ? t('chunk.findCountCapped', counts)
            : t('chunk.findCount', counts);

        const here = Number(params.get('at')?.split('-')[0]);
        hitsBox.innerHTML = r.hits.map(h => {
            const url = `#/chunk/${encodeURIComponent(prefix)}/${h.chunk}?`
                + new URLSearchParams({ ...state, at: `${h.start}-${h.end}`, in: h.field });
            // The hit being looked at right now, so a list of forty stays legible
            // after the jump — you can see where you are in it.
            const current = h.chunk === i && h.start === here && h.field === (params.get('in') || 'translation');
            return `<div class="cs-row${current ? ' cs-current' : ''}">
                <a class="cs-hit" href="${url}">
                    <span class="cs-n">${h.chunk + 1}</span>
                    ${h.field === 'original' ? `<span class="badge">${esc(t('chunk.findOrig'))}</span>` : ''}
                    <span class="cs-line">…${esc(h.before)}<mark>${esc(h.match)}</mark>${esc(h.after)}…</span>
                </a>
                ${h.field === 'original' ? '' : `<button class="cs-rep" data-chunk="${h.chunk}" data-start="${h.start}" data-end="${h.end}"
                    title="${esc(t('chunk.replaceOneTitle'))}">${esc(t('chunk.replaceOne'))}</button>`}
            </div>`;
        }).join('');
        app.querySelector('.cs-current')?.scrollIntoView({ block: 'nearest' });
        // The hit rows were just rebuilt, and their replace buttons with them.
        updateReplaceGate();
    }

    qBox.addEventListener('input', () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(runSearch, 250);
    });
    for (const el of [fieldBox, wholeBox, caseBox]) el.addEventListener('change', runSearch);
    toBox.addEventListener('input', updateReplaceGate);
    emptyBox.addEventListener('change', updateReplaceGate);
    updateReplaceGate();

    /**
     * Carry out a replace and offer to take it back.
     *
     * The offer is the point. A replace across forty chunks is not something a
     * person can check by looking, and the moment they can tell it was wrong is
     * the moment after it happened — so the way back is put in front of them
     * then, rather than left to be reconstructed from forty histories.
     */
    /** The chunk on screen, after the store was changed underneath it. */
    async function reloadText() {
        try {
            const fresh = await api(`/api/projects/${encodeURIComponent(prefix)}/chunks/${i}`);
            chunk.translation = fresh.chunk.translation || '';
            ta.value = chunk.translation;
        } catch { /* the store is right either way; the next visit will show it */ }
    }

    async function replace(body, confirmText) {
        // A replace writes the stored translation, and the box on screen may hold
        // something the store has never seen. Going ahead would throw that away
        // without a word — and the writing somebody has not saved yet is exactly
        // the writing they would least like to lose.
        if (ta.value !== (chunk.translation || '') && !await ask({ text: t('chunk.replaceUnsaved'), danger: true })) return;
        if (confirmText && !await ask(confirmText)) return;
        let r;
        try {
            r = await api(`/api/projects/${encodeURIComponent(prefix)}/replace`, { method: 'POST', body });
        } catch (e) { toast(t('common.error', { msg: e.message }), 'error'); return; }

        if (!r.replacements) { toast(t('chunk.replaceNone'), 'error'); return; }
        // Refreshed in place rather than by redrawing the page: a redraw would
        // empty the replacement box, and the next occurrence is usually replaced
        // with the same word as the last.
        await reloadText();
        runSearch();
        toast(t('chunk.replaced', { n: fmtNum(r.replacements), chunks: fmtNum(r.chunks) }), 'ok', {
            label: t('chunk.replaceUndo'),
            action: async () => {
                await api(`/api/projects/${encodeURIComponent(prefix)}/replace/undo`, { method: 'POST', body: { batch: r.batch } });
                toast(t('chunk.replaceUndone'), 'ok');
                await reloadText();
                runSearch();
            },
        });
    }

    document.getElementById('cs-all').addEventListener('click', () => {
        const state = searchQuery();
        if (state.q.length < 2) { qBox.focus(); return; }
        const shown = hitsBox.querySelectorAll('.cs-rep').length;
        const what = { from: state.q, to: toBox.value, n: fmtNum(shown) };
        // Emptying the box is a legitimate way to delete a word everywhere, and
        // it is also what an unfinished thought looks like. The question says
        // which one is about to happen.
        const ask = toBox.value ? t('chunk.replaceAllConfirm', what) : t('chunk.replaceAllDeleteConfirm', what);
        replace({ q: state.q, to: toBox.value, whole: wholeBox.checked, case: caseBox.checked }, ask);
    });

    hitsBox.addEventListener('click', (e) => {
        const btn = e.target.closest('.cs-rep');
        if (!btn) return;
        const state = searchQuery();
        replace({
            q: state.q, to: toBox.value, whole: wholeBox.checked, case: caseBox.checked,
            at: { chunk: Number(btn.dataset.chunk), start: Number(btn.dataset.start), end: Number(btn.dataset.end) },
        });
    });

    // Ctrl+Shift+F, the "find in files" of every editor. Ctrl+F is left to the
    // browser: this page is longer than its text box, and taking away the way to
    // search the rest of it would be a poor trade for one keystroke.
    const onKey = (e) => {
        if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'F' || e.key === 'f')) {
            e.preventDefault();
            openSearch();
        } else if (e.key === 'Escape' && !panel.hidden && document.activeElement !== ta) {
            closeSearch();
        }
    };
    document.addEventListener('keydown', onKey);
    setCleanup(() => document.removeEventListener('keydown', onKey));

    if (params.get('q')) { openSearch(false); runSearch(); }

    // Arriving somewhere precise: a finding's quote, or a search hit.
    const focused = focusKey && findings.find(f => f.key === focusKey && f.start !== undefined);
    const at = (params.get('at') || '').split('-').map(Number);
    if (focused) {
        app.querySelector('.cf-focus')?.scrollIntoView({ block: 'nearest' });
        showQuote(focused.start, focused.end);
    } else if (at.length === 2 && Number.isFinite(at[0]) && Number.isFinite(at[1])) {
        if ((params.get('in') || 'translation') === 'original') markInOriginal(at[0], at[1]);
        else showQuote(at[0], at[1]);
    }

    // Toggle original pane — persisted so it stays hidden while navigating chunks
    const panes = document.getElementById('c-panes');
    const toggleBtn = document.getElementById('c-toggle-orig');
    function applyOrigHidden(hidden) {
        panes.classList.toggle('hide-original', hidden);
        toggleBtn.textContent = hidden ? t('chunk.showOriginal') : t('chunk.hideOriginal');
        // There is nothing to keep in step with a pane that is not shown.
        const syncWrap = document.getElementById('c-sync-wrap');
        if (syncWrap) syncWrap.hidden = hidden;
    }
    applyOrigHidden(localStorage.getItem('prozetta.hideOriginal') === '1');
    toggleBtn.addEventListener('click', () => {
        const hidden = !panes.classList.contains('hide-original');
        localStorage.setItem('prozetta.hideOriginal', hidden ? '1' : '0');
        applyOrigHidden(hidden);
    });

    // Scroll one pane and the other follows. In proportion rather than by pixels
    // or by lines: the two panes hold the same passage at different lengths, and
    // only a fraction of the whole means the same thing on both sides. Line
    // counting would drift with every wrapped line, which in prose is most of
    // them.
    //
    // On by default — reading a translation against its original is what this
    // screen is for — and remembered per browser, like the other two controls
    // beside it.
    const origText = panes.querySelector('#c-pane-orig .original-text');
    const syncBox = document.getElementById('c-sync');
    syncBox.checked = localStorage.getItem('prozetta.syncScroll') !== '0';
    syncBox.addEventListener('change', () =>
        localStorage.setItem('prozetta.syncScroll', syncBox.checked ? '1' : '0'));

    // Mirroring a scroll scrolls the other pane, which would mirror straight
    // back and fight the hand doing the scrolling. The lock is released a frame
    // later, by which time the echo has been dispatched and ignored.
    let mirroring = false;
    function follow(from, to) {
        if (!syncBox.checked || mirroring || panes.classList.contains('hide-original')) return;
        const fromRange = from.scrollHeight - from.clientHeight;
        const toRange = to.scrollHeight - to.clientHeight;
        if (fromRange <= 0 || toRange <= 0) return;
        mirroring = true;
        to.scrollTop = (from.scrollTop / fromRange) * toRange;
        requestAnimationFrame(() => { mirroring = false; });
    }
    if (origText) {
        origText.addEventListener('scroll', () => follow(origText, ta));
        ta.addEventListener('scroll', () => follow(ta, origText));
        // Arriving on a finding's quote scrolls the editor before any of this is
        // wired, so the original starts out on a different page of the book.
        // One alignment on entry, and the two open together.
        follow(ta, origText);
    }

    // Reader font size — applied to both panes via a CSS variable, persisted.
    const FONT_DEFAULT = 15, FONT_MIN = 11, FONT_MAX = 32;
    const sizeLabel = document.getElementById('c-font-size');
    function readFontSize() {
        const v = parseInt(localStorage.getItem('prozetta.fontSize'), 10);
        return Number.isFinite(v) ? Math.min(FONT_MAX, Math.max(FONT_MIN, v)) : FONT_DEFAULT;
    }
    function applyFontSize(px) {
        const size = Math.min(FONT_MAX, Math.max(FONT_MIN, px));
        localStorage.setItem('prozetta.fontSize', String(size));
        panes.style.setProperty('--reader-font', size + 'px');
        sizeLabel.textContent = size;
        sizeLabel.title = t('chunk.fontResetTitle', { size });
    }
    applyFontSize(readFontSize());
    document.getElementById('c-font-dec').addEventListener('click', () => applyFontSize(readFontSize() - 1));
    document.getElementById('c-font-inc').addEventListener('click', () => applyFontSize(readFontSize() + 1));
    sizeLabel.addEventListener('click', () => applyFontSize(FONT_DEFAULT));

    async function saveChunk(approve) {
        const body = { translation: ta.value };
        if (approve) body.translation_status = 'success';
        try {
            await api(`/api/projects/${encodeURIComponent(prefix)}/chunks/${i}`, { method: 'PUT', body });
            toast(approve ? t('chunk.savedApproved') : t('chunk.saved'), 'ok');
            if (approve) renderChunk(prefix, i);
        } catch (e) {
            toast(e.message, 'error');
        }
    }

    // --- Advice of one's own for this chunk ---
    //
    // Queued, not applied: the next translation run fixes the saved translation
    // with it, the same way it acts on an accepted review finding. The queue is
    // listed here because nothing else on this page shows it, and advice nobody
    // can see is advice nobody can take back.
    const adviceBox = document.getElementById('c-advice-box');
    function drawQueue() {
        const items = chunk.advice || [];
        document.getElementById('ca-queue').innerHTML = items.length ? `
            <div class="cfg-hint" style="margin-top:8px">${esc(t('man.chunkQueue', { n: items.length }))}</div>
            ${items.map(a => `<div class="rev-item"><div class="rev-head">
                <span class="rev-issue">${esc(a.issue === 'manual' ? t('rev.manualIssue') : (a.issue || ''))}</span>
                <span class="spacer"></span>
                <button data-ca-remove="${esc(a.key || '')}">${esc(t('rev.queueRemove'))}</button>
            </div>
            ${a.quote ? `<div class="rev-quote">«${esc(a.quote)}»</div>` : ''}
            <div class="rev-advice">→ ${esc(a.advice || '')}</div></div>`).join('')}` : '';
    }
    document.getElementById('c-advice')?.addEventListener('click', () => {
        adviceBox.hidden = !adviceBox.hidden;
        if (adviceBox.hidden) return;
        // A phrase selected in the translation is what the advice is about.
        const picked = ta.value.slice(ta.selectionStart, ta.selectionEnd).trim();
        if (picked) document.getElementById('ca-quote').value = picked;
        drawQueue();
        document.getElementById('ca-advice').focus();
    });
    // This chunk always, plus whatever else the fields name: a fault noticed
    // here is often a fault wherever the same word stands.
    const adviceBody = (preview) => {
        const extra = document.getElementById('ca-chunks').value.trim();
        return {
            advice: document.getElementById('ca-advice').value.trim(),
            quote: document.getElementById('ca-quote').value.trim(),
            chunks: extra ? `${i + 1}, ${extra}` : String(i + 1),
            search: document.getElementById('ca-search').value,
            where: document.getElementById('ca-where').value,
            preview,
        };
    };
    const showAdviceReach = (res) => {
        const list = l => l.map(n => n + 1).join(', ');
        const parts = [res.chunks.length
            ? t('man.found', { n: res.chunks.length, list: list(res.chunks.slice(0, 40)) + (res.chunks.length > 40 ? '…' : '') })
            : t('man.none')];
        if (res.untranslated?.length) parts.push(t('man.untranslated', { list: list(res.untranslated.slice(0, 20)) }));
        document.getElementById('ca-result').textContent = parts.join(' · ');
    };
    document.getElementById('ca-preview').addEventListener('click', async () => {
        try { showAdviceReach(await api(`/api/projects/${encodeURIComponent(prefix)}/advice/add`, { method: 'POST', body: adviceBody(true) })); }
        catch (err) { document.getElementById('ca-result').textContent = err.message; }
    });
    document.getElementById('ca-add').addEventListener('click', async (e) => {
        const body = adviceBody(false);
        e.target.disabled = true;
        try {
            const res = await api(`/api/projects/${encodeURIComponent(prefix)}/advice/add`, { method: 'POST', body });
            if (res.preview) throw new Error(t('man.notTranslated'));
            if (res.chunks.includes(i)) {
                chunk.advice = [...(chunk.advice || []),
                    { key: res.key, issue: 'manual', advice: body.advice, ...(body.quote ? { quote: body.quote } : {}) }];
            }
            for (const id of ['ca-advice', 'ca-quote', 'ca-chunks', 'ca-search']) document.getElementById(id).value = '';
            showAdviceReach(res);
            drawQueue();
            toast(t('man.added', { n: res.chunks.length }), 'ok');
        } catch (err) {
            toast(t('common.error', { msg: err.message }), 'error');
        }
        e.target.disabled = false;
    });
    document.getElementById('ca-queue').addEventListener('click', async (e) => {
        const key = e.target.dataset.caRemove;
        if (key === undefined) return;
        try {
            await api(`/api/projects/${encodeURIComponent(prefix)}/advice/remove`,
                { method: 'POST', body: { chunk: i, key: key || undefined } });
            chunk.advice = (chunk.advice || []).filter(a => (a.key || '') !== key);
            drawQueue();
        } catch (err) {
            toast(t('common.error', { msg: err.message }), 'error');
        }
    });

    document.getElementById('c-save').addEventListener('click', () => saveChunk(false));
    document.getElementById('c-approve').addEventListener('click', () => saveChunk(true));
    document.getElementById('c-reset').addEventListener('click', async () => {
        // Queued advice goes with the translation it was written about, and a
        // person who queued it should hear that before it is gone.
        const queued = chunk.advice?.length || 0;
        const question = t('chunk.resetConfirm') + (queued ? '\n\n' + t('chunk.resetConfirmAdvice', { n: queued }) : '');
        if (!await ask({ text: question, confirm: t('dlg.reset'), danger: true })) return;
        try {
            await api(`/api/projects/${encodeURIComponent(prefix)}/chunks/${i}`, { method: 'PUT', body: { reset: true } });
            toast(t('chunk.resetDone'), 'ok');
            renderChunk(prefix, i);
        } catch (e) {
            toast(e.message, 'error');
        }
    });
}
