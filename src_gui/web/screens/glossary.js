/* The glossary editor. */

import { app, esc, fromTranslation, api, toast, STAGE_LABEL, fmtNum, setCrumbs, crumbBook, crumbHome, setBookTabs, refreshTabCounts, setHelp } from '../ui/core.js';
import { setCleanup, guardLeaving } from '../ui/router.js';
import { createBookCallPanel } from '../ui/bookcall.js';
import { createChatRoute } from '../ui/chat-route.js';
import { t } from '../i18n.js';
import { ask, askChoices } from '../ui/dialog.js';
import { showError, clearError } from '../ui/notice.js';

export async function renderGlossary(prefix, params = new URLSearchParams()) {
    setCrumbs(`${crumbHome()} / ${crumbBook(prefix)}`);
    setBookTabs(prefix, 'glossary');
    setHelp('glossary');
    app.innerHTML = `<div class="loading">${esc(t('common.loading'))}</div>`;

    let terms, words, counts, findings, forms, people, noteLimit, review, estimate, running, bookModel, unconfirmed;
    try {
        const data = await api(`/api/projects/${encodeURIComponent(prefix)}/glossary`);
        terms = data.terms;
        words = data.words ?? null;
        counts = data.counts;
        findings = data.findings || [];
        forms = data.forms || [];
        people = data.people || [];
        noteLimit = data.noteLimit || 120;
        review = data.review || null;
        estimate = data.estimate || {};
        running = !!data.running;
        bookModel = data.bookModel || { enabled: true };
        unconfirmed = new Set(data.unconfirmed || []);
    } catch (e) {
        app.innerHTML = `<div class="loading">${esc(t('common.error', { msg: e.message }))}</div>`;
        return;
    }

    let dirty = false;
    // The glossary the finished chunks are compared against: as this page found
    // it, and as it was last saved once the changes were queued or waved away.
    const snapshot = () => terms.map(({ original, type, translation, gender }) => ({ original, type, translation, gender }));
    let reachFrom = snapshot();
    let savedTerms = reachFrom;
    let reach = [];
    let filter = '';
    const cleanupTimers = [];
    // Findings come from the server, which compares the saved glossary against
    // the source text. They therefore refresh on save, not on keystroke: an
    // in-flight edit keeps the marker it had until it is written.
    //
    // "Untranslated" is separated from the rest because it is not an error but
    // a decision: leaving LupuSoft, SOCA or CapG in Latin is a transliteration
    // policy, and on real glossaries those entries outnumber the actual defects
    // (96 against 20 on one book). Mixed into one filter they bury everything
    // that needs fixing.
    const isPolicy = f => f.kind === 'untranslated';
    const isModel = f => f.kind === 'model';
    // An offer to link a form of a name to its fuller entry. Not a defect —
    // leaving "Johnson" unlinked translates exactly as before — so it has its
    // own filter and stays out of the defect count.
    const isHint = f => f.kind === 'linkHint';
    const isDefect = f => !isPolicy(f) && !isModel(f) && !isHint(f);
    const countDefects = () => findings.filter(f => f && f.some(isDefect)).length;
    const countPolicy = () => findings.filter(f => f && f.length && f.every(isPolicy)).length;
    const countModel = () => findings.filter(f => f && f.some(isModel)).length;

    // Counted from what is on screen rather than taken from the server, so that
    // applying or dismissing the last finding frees the "ask" button at once
    // instead of after a round trip.
    // Taken from an earlier book's translation by the preparation, with a quote
    // it could not find there: waiting for a check by hand until marked checked.
    const isUnconfirmed = x => !x.checked && unconfirmed.has(String(x.original || '').trim().toLowerCase());

    const countOutstanding = () =>
        findings.reduce((n, f) => n + (f || []).filter(isModel).length, 0) + (review?.additions?.length || 0) + (review?.passport?.length || 0);
    let rowFilter = 'all';   // 'all' | 'defects' | 'untranslated' | 'model' | 'forms' | 'people'
    // Display order only. The file keeps the order somebody edited it into, and
    // saving writes `terms`, which this never touches — rows carry their own
    // index, so an edit lands on the entry it was made on however they are sorted.
    let rowSort = 'file';    // 'file' | 'original' | 'translation'

    const knownTypes = [...new Set(['name', 'term', ...terms.map(t => t.type).filter(Boolean)])];

    app.innerHTML = `
        <h2>${esc(t('gloss.heading'))}: ${esc(prefix)}</h2>
        <div class="toolbar">
            <input id="g-search" type="search" placeholder="${esc(t('gloss.search'))}" style="width:220px">
            <button id="g-add">${esc(t('gloss.addTerm'))}</button>
            <button id="g-import">${esc(t('gloss.import'))}</button>
            <button id="g-reference" data-chat-stage="c.reference" title="${esc(t('gloss.referenceTitle'))}">${esc(t('chat.stepReference'))}</button>
            <button id="g-prune" data-chat-stage="c.prune" title="${esc(t('gloss.pruneTitle'))}">${esc(t('chat.stepPrune'))}</button>
            <span id="g-count" class="badge"></span>
            <span class="badge" title="${esc(t('gloss.junkHintTitle'))}">${esc(t('gloss.junkHint'))}</span>
            <select id="g-issues" class="issues-select" title="${esc(t('gloss.issuesTitle'))}"></select>
            <select id="g-sort" class="issues-select" title="${esc(t('gloss.sortTitle'))}">
                <option value="file">${esc(t('gloss.sortFile'))}</option>
                <option value="original">${esc(t('gloss.sortOriginal'))}</option>
                <option value="translation">${esc(t('gloss.sortTranslation'))}</option>
            </select>
            <span class="spacer"></span>
            <span id="g-dirty" class="dirty" hidden>${esc(t('gloss.unsaved'))}</span>
            <button id="g-save" class="primary">${esc(t('common.save'))}</button>
        </div>
        <div id="g-import-panel" class="card" hidden></div>
        <div id="g-chat-panel" hidden>
            <div class="rev-head"><strong id="g-chat-title"></strong><span id="g-chat-note" class="ask-note"></span>
                <span class="spacer"></span><button id="g-chat-close">${esc(t('common.close'))}</button></div>
            <div id="g-chat-card"></div>
        </div>
        <div id="g-reach" class="card rev-head" hidden></div>
        <div id="g-review"></div>
        <div id="g-decide-error" hidden></div>
        <div id="g-bookcall"></div>
        <table class="glossary">
            <thead><tr>
                <th style="width:22%">${esc(t('gloss.colOriginal'))}</th>
                <th style="width:22%">${esc(t('gloss.colTranslation'))}</th>
                <th style="width:10%">${esc(t('gloss.colType'))}</th>
                <th style="width:8%">${esc(t('gloss.colGender'))}</th>
                <th>${esc(t('gloss.colNotes'))}</th>
                <th style="width:60px" title="${esc(t('gloss.colCountTitle'))}">#</th>
                <th style="width:76px"></th>
            </tr></thead>
            <tbody id="g-body"></tbody>
        </table>
    `;

    const tbody = document.getElementById('g-body');
    const dirtyEl = document.getElementById('g-dirty');
    const countEl = document.getElementById('g-count');

    function markDirty() { dirty = true; dirtyEl.hidden = false; updateAsk(); syncDecisions(); }

    // --- Decisions: written at once ---
    //
    // A decision on a finding does not wait for Save. It used to, when it was
    // an acceptance, while a rejection beside it did not: leaving the page kept
    // the one and lost the other. Save is for edits made in the table by hand.
    //
    // The two do not mix. Save sends the whole glossary, and so does an
    // acceptance: with unsaved edits in the table, a decision would write them
    // too, half-typed. So while there are any, the decisions wait, and say so.
    let deciding = false;

    /** Why nothing can be decided now, or ''. */
    function decideBlock() {
        if (dirty) return t('gloss.decideDirty');
        if (asking || running || chatBusy) return t('gloss.decideBusy');
        return '';
    }

    /** Set every deciding button on the page by whether it may be pressed. */
    function syncDecisions() {
        const why = decideBlock();
        document.querySelectorAll('#g-review [data-decides], #g-body [data-decides]').forEach(b => {
            b.disabled = !!why || deciding;
            if (why) b.title = why; else if (b.dataset.title) b.title = b.dataset.title; else b.removeAttribute('title');
        });
        const note = document.getElementById('rv-block');
        if (note) { note.textContent = why; note.hidden = !why; }
    }

    // --- a saved change and the chunks already translated ---

    const askReach = (body) => api(`/api/projects/${encodeURIComponent(prefix)}/glossary-reach`, { method: 'POST', body });

    /** After a save: the strip saying how many finished chunks the changes concern. */
    async function updateReach() {
        const strip = document.getElementById('g-reach');
        try { reach = (await askReach({ before: reachFrom })).changes; }
        catch { return; }   // the save itself went through; the strip stays as it was
        if (!strip?.isConnected) return;
        // Nothing to offer where every chunk shows the new rendering already.
        const open = reach.some(c => c.missing !== 0);
        strip.hidden = !open;
        if (!open) return;
        strip.innerHTML = `<span>${esc(t('gloss.reach', { n: reach.filter(c => c.missing !== 0).length }))}</span>
            <span class="spacer"></span>
            <button id="g-reach-show" class="primary">${esc(t('gloss.reachShow'))}</button>
            <button id="g-reach-drop">${esc(t('gloss.reachDrop'))}</button>`;
        document.getElementById('g-reach-show').addEventListener('click', showReach);
        document.getElementById('g-reach-drop').addEventListener('click', dropReach);
    }

    function dropReach() {
        // From the disk's state: with unsaved edits on the page, those are still to come.
        reachFrom = savedTerms;
        reach = [];
        document.getElementById('g-reach').hidden = true;
    }

    async function showReach() {
        const genders = { m: t('gloss.genderM'), f: t('gloss.genderF'), n: t('gloss.genderN'), '': t('gloss.genderNone') };
        const shown = v => genders[v] ?? v;
        const picked = await askChoices({
            title: t('gloss.reachTitle'), text: t('gloss.reachText'), confirm: t('gloss.reachQueue'),
            choices: reach.map(c => ({
                label: c.field === 'gender'
                    ? t('gloss.reachGender', { names: c.names.join(', '), from: shown(c.from), to: shown(c.to) })
                    : t('gloss.reachRendering', { names: c.names.join(', '), from: c.from, to: c.to }),
                // A gender may be right in every one of them: that one is a person's to tick.
                checked: !!c.missing,
                options: [
                    ...(c.missing ? [{ value: 'missing', label: t('gloss.reachMissing', { n: c.missing }) }] : []),
                    ...(c.missing !== c.chunks ? [{ value: 'all', label: t('gloss.reachAll', { n: c.chunks }) }] : []),
                ],
            })),
        });
        const picks = (picked || []).map((v, i) => v && { id: reach[i].id, all: v === 'all' }).filter(Boolean);
        if (!picks.length) return;
        try {
            const r = await askReach({ before: reachFrom, picks });
            toast(t('gloss.reachQueued', { n: r.queued }), 'ok');
            dropReach();
        } catch (e) { toast(e.message, 'error'); }
    }

    /**
     * Carry out a decision and write it: `change` alters the glossary on the
     * page, `close` ({ key, action }) closes a finding without altering it. If
     * the writing fails, the page goes back to what the disk holds.
     */
    async function decide({ change, close }) {
        if (deciding || decideBlock()) return false;
        const slot = document.getElementById('g-decide-error');
        clearError(slot);
        const before = structuredClone({ terms, counts, findings, people, additions: review?.additions, passport: review?.passport, decided: review?.decided });
        deciding = true;
        let failed = null;
        try {
            change?.();
            if (change) {
                await api(`/api/projects/${encodeURIComponent(prefix)}/glossary`, { method: 'PUT', body: terms });
                savedTerms = snapshot();
                updateReach();
            }
            if (close) await api(`/api/projects/${encodeURIComponent(prefix)}/glossary-review/decide`, { method: 'POST', body: close });
        } catch (err) { failed = err; }
        deciding = false;
        if (failed) {
            terms.splice(0, terms.length, ...before.terms);
            counts.splice(0, counts.length, ...before.counts);
            findings.splice(0, findings.length, ...before.findings);
            people = before.people;
            cards.clear();
            openCard = null;
            if (review) Object.assign(review, { additions: before.additions, passport: before.passport, decided: before.decided });
            showError(slot, t('gloss.decideError', { msg: failed.message }));
            await refresh();
        }
        renderFilter();
        renderRows();
        if (failed) return false;
        refreshTabCounts();
        refreshSoon();
        return true;
    }

    /**
     * Read back what the server now sees: occurrence counts, defects, groups of
     * forms and what is still outstanding are computed from the saved glossary
     * against the book. With unsaved edits only the findings are taken.
     */
    async function refresh() {
        let fresh;
        try { fresh = await api(`/api/projects/${encodeURIComponent(prefix)}/glossary`); }
        catch { return; }   // the screen as it is, rather than blank
        if (deciding) return;
        findings.splice(0, findings.length, ...(fresh.findings || []));
        if (!dirty) {
            const same = fresh.terms.length === terms.length && fresh.terms.every((x, i) => x.original === terms[i].original);
            terms.splice(0, terms.length, ...fresh.terms);
            counts.splice(0, counts.length, ...(fresh.counts || []));
            words = fresh.words ?? null;
            forms = fresh.forms || [];
            people = fresh.people || [];
            openCard = null;
            // Picks made on other people's cards are by row: they hold while the rows do.
            if (!same) cards.clear();
        }
        review = fresh.review || null;
        estimate = fresh.estimate || estimate;
        running = !!fresh.running;
        renderFilter();
        renderRows();
    }

    // A second or two on a large glossary, so it follows a run of decisions
    // rather than each — and not under the hand of someone in a field or a card.
    let refreshTimer = null;
    cleanupTimers.push(() => clearTimeout(refreshTimer));
    function refreshSoon() {
        clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => {
            if (dirty || openCard || tbody.contains(document.activeElement)) return;
            refresh();
        }, 1500);
    }

    // --- "Ask the model": one whole-book call, run from here ---
    //
    // Guarded rather than merely offered. The call is expensive and rate-limited
    // (a free tier allows twenty a day), it reads the glossary from disk rather
    // than from this screen, and its findings are addressed to the entries as
    // they are now. Each of those is a reason it must not be pressed at the
    // wrong moment, and the reason is stated on the button rather than left for
    // the user to discover from a confusing result.
    let asking = false;
    // The reference check or the pruning: which card is open under the
    // toolbar, and whether a job of theirs is running.
    let chatStage = null;
    let chatBusy = false;

    function askState() {
        if (asking || running || chatBusy) return { ok: false, why: t('gloss.askBusyTitle') };
        if (dirty) return { ok: false, why: t('gloss.askDirtyTitle') };
        const pending = countOutstanding();
        if (pending > 0) return { ok: false, why: t('gloss.askPendingTitle', { n: pending }) };
        const total = (estimate.bookTokens || 0) + (estimate.glossaryTokens || 0);
        if (estimate.budget && total > estimate.budget) {
            return { ok: false, why: t('gloss.askTooBig', { n: fmtNum(total), budget: fmtNum(estimate.budget) }) };
        }
        return { ok: true, why: t('gloss.askTitle', { n: fmtNum(total) }) };
    }

    function updateAsk() {
        updateChatButtons();
        syncDecisions();
        const btn = document.getElementById('g-ask');
        if (!btn) return;
        const { ok, why } = askState();
        btn.disabled = !ok;
        btn.title = why;
        btn.textContent = asking ? t('gloss.askRunning') : t('gloss.ask');
        const note = document.getElementById('g-ask-note');
        if (note) note.textContent = ok || asking ? '' : why;
    }

    // The same syntax src_v4/core/glossary_links.js reads: the whole note is
    // "= <prime>".
    const linkOf = notes => { const m = /^=\s*(\S[\s\S]*?)\s*$/.exec(String(notes || '').trim()); return m ? m[1] : null; };

    // The filter is rebuilt rather than written once: after a save the server
    // re-analyses the glossary, and the counts here have to follow — otherwise
    // the only way to see the effect of an edit is F5.
    function renderFilter() {
        const box = document.getElementById('g-issues');
        if (!box) return;
        const defects = countDefects(), policy = countPolicy(), model = countModel();
        const formCount = new Set(forms.filter(Boolean).map(f => f.group)).size;
        const imported = terms.filter(x => x.from).length;
        const checked = terms.filter(x => x.checked).length;
        const toConfirm = terms.filter(isUnconfirmed).length;
        box.hidden = !(defects || policy || model || formCount || people.length || imported || checked || toConfirm);
        const keep = box.value || rowFilter;
        box.innerHTML = `<option value="all">${esc(t('gloss.filterAll'))}</option>`
            + (model ? `<option value="model">${esc(t('gloss.filterModel', { n: model }))}</option>` : '')
            + (toConfirm ? `<option value="unconfirmed" title="${esc(t('gloss.filterUnconfirmedTitle'))}">${esc(t('gloss.filterUnconfirmed', { n: toConfirm }))}</option>` : '')
            + (defects ? `<option value="defects">${esc(t('gloss.filterDefects', { n: defects }))}</option>` : '')
            + (formCount ? `<option value="forms">${esc(t('gloss.filterForms', { n: formCount }))}</option>` : '')
            + (people.length ? `<option value="people">${esc(t('gloss.filterPeople', { n: people.length }))}</option>` : '')
            + (policy ? `<option value="untranslated">${esc(t('gloss.filterUntranslated', { n: policy }))}</option>` : '')
            + (imported ? `<option value="imported">${esc(t('gloss.filterImported', { n: imported }))}</option>` : '')
            + (checked ? `<option value="unchecked">${esc(t('gloss.filterUnchecked', { n: terms.length - checked }))}</option>`
                + `<option value="checked">${esc(t('gloss.filterChecked', { n: checked }))}</option>` : '');
        // A filter whose category just emptied falls back to showing everything.
        box.value = [...box.options].some(o => o.value === keep) ? keep : 'all';
        rowFilter = box.value;
    }

    function renderRows() {
        const q = filter.toLowerCase();
        // The cards carry their own headings; the table's would sit over them
        // naming columns they do not have.
        const thead = tbody.closest('table').querySelector('thead');
        if (thead) thead.hidden = rowFilter === 'people';
        if (rowFilter === 'people') { moreObserver?.disconnect(); renderPeople(q); return; }
        const rows = terms.map((t, idx) => ({ t, idx }))
            .filter(({ idx }) => {
                if (rowFilter === 'all') return true;
                const f = findings[idx] || [];
                if (rowFilter === 'model') return f.some(isModel);
                if (rowFilter === 'defects') return f.some(isDefect);
                if (rowFilter === 'forms') return !!forms[idx];
                if (rowFilter === 'imported') return !!terms[idx].from;
                if (rowFilter === 'checked') return !!terms[idx].checked;
                if (rowFilter === 'unchecked') return !terms[idx].checked;
                if (rowFilter === 'unconfirmed') return isUnconfirmed(terms[idx]);
                return f.some(isPolicy);
            })
            .filter(({ t }) => !q
                || (t.original || '').toLowerCase().includes(q)
                || (t.translation || '').toLowerCase().includes(q)
                || (t.notes || '').toLowerCase().includes(q));

        // Grouped under the filter that is about groups — there the order IS the
        // information, and an alphabet would scatter the blocks it exists to
        // gather. Otherwise the chosen order, defaulting to the file's own.
        if (rowFilter === 'forms') {
            rows.sort((a, b) => {
                const fa = forms[a.idx], fb = forms[b.idx];
                return (fb.spread - fa.spread) || (fa.group - fb.group) || (a.idx - b.idx);
            });
        } else if (rowSort !== 'file') {
            // localeCompare rather than < : it puts «Ё» where a reader expects it,
            // sorts a Cyrillic glossary against a Latin one sensibly, and treats
            // «Дом 2» and «Дом 10» as a person would.
            const key = rowSort === 'original' ? 'original' : 'translation';
            rows.sort((a, b) => String(a.t[key] || '').localeCompare(String(b.t[key] || ''),
                undefined, { sensitivity: 'base', numeric: true }) || (a.idx - b.idx));
        }

        countEl.textContent = `${rows.length} / ${terms.length}` + (words != null && words !== terms.length ? ` · ${t('gloss.words', { n: words })}` : '');

        // The same list drawn again after an edit keeps as many rows as had
        // been scrolled through, so the page does not jump; another filter,
        // search or order starts from the top.
        const key = [rowFilter, rowSort, q].join('\u0001');
        const shown = Math.min(rows.length, key === view.key ? Math.max(view.shown, ROWS_AT_ONCE) : ROWS_AT_ONCE);
        view = { key, rows, shown };
        tbody.innerHTML = rows.slice(0, shown).map(rowHtml).join('') + moreRow();
        watchMore();
        syncDecisions();

        // Every path that changes a finding ends here, so the guard on the
        // "ask the model" button is refreshed in one place rather than six —
        // and so are the counts above the findings, "accept all" among them.
        updateAsk();
        renderReview();
    }

    // A glossary of 2269 entries drawn whole was 45 000 elements, 11 000 of
    // them fields: opening it, every filter and every letter typed into the
    // search waited two or three seconds while the browser took the old table
    // down and put the new one up. So the rows are drawn a portion at a time,
    // the next as the list is scrolled near its end.
    const ROWS_AT_ONCE = 200;
    let view = { key: null, rows: [], shown: 0 };
    let moreObserver = null;
    cleanupTimers.push(() => moreObserver?.disconnect());

    function moreRow() {
        const left = view.rows.length - view.shown;
        return left > 0 ? `<tr class="g-more"><td colspan="7"><button data-more>${esc(t('gloss.moreRows', { n: left }))}</button></td></tr>` : '';
    }

    function watchMore() {
        moreObserver?.disconnect();
        const more = tbody.querySelector('tr.g-more');
        if (!more) return;
        moreObserver = new IntersectionObserver((seen) => {
            if (seen.some(e => e.isIntersecting)) drawMore();
        }, { rootMargin: '800px 0px' });
        moreObserver.observe(more);
    }

    function drawMore() {
        const from = view.shown;
        view.shown = Math.min(view.rows.length, from + ROWS_AT_ONCE);
        tbody.querySelector('tr.g-more')?.remove();
        tbody.insertAdjacentHTML('beforeend', view.rows.slice(from, view.shown).map(rowHtml).join('') + moreRow());
        watchMore();
        syncDecisions();
    }
    tbody.addEventListener('click', (e) => { if (e.target.closest('[data-more]')) drawMore(); });

    function rowHtml({ t: term, idx }) {
        const cnt = counts[idx];
        const issues = findings[idx] || [];
        const defects = issues.filter(i => !isPolicy(i) && !isHint(i));
        const worst = defects.some(i => i.kind === 'absent' || i.kind === 'inconsistent' || i.kind === 'badLink')
            ? 'bad' : defects.length ? 'warn' : issues.length ? 'note' : '';
        const modelIssues = issues.filter(isModel);
        const issueTitle = issues.map(i => '• ' + i.detail).join('\n');
        const typeOpts = knownTypes.map(k =>
            `<option value="${esc(k)}" ${term.type === k ? 'selected' : ''}>${esc(k)}</option>`).join('');
        // Members of one group get the same tint and neighbouring groups
        // alternate, so under the group filter the eye reads blocks rather
        // than a list. Nothing is shaded outside that filter — the shading
        // means "these are the same word", which is only being claimed there.
        const g = rowFilter === 'forms' ? forms[idx] : null;
        const groupClass = g ? ` form-group form-group-${g.group % 2}` : '';
        const groupTitle = g ? ` title="${esc(t('gloss.formsRow', { n: g.size }))}"` : '';
        return `<tr data-idx="${idx}"${groupTitle} class="${worst ? 'has-issue issue-' + worst : ''}${groupClass}">
            <td><input data-f="original" value="${esc(term.original)}">${issues.length
                ? `<span class="issue-flag" title="${esc(issueTitle)}">${worst === 'note' ? '·' : issues.length > 1 ? issues.length : '!'}</span>` : ''}${term.from
                ? `<span class="badge" title="${esc(t('gloss.fromTitle', { from: term.from }))}">${esc(t('gloss.fromBadge'))}</span>` : ''}</td>
            <td><input data-f="translation" value="${esc(term.translation)}"></td>
            <td><select data-f="type">${typeOpts}</select></td>
            <td><select data-f="gender">
                <option value="" ${!term.gender ? 'selected' : ''}>${esc(t('gloss.genderNone'))}</option>
                <option value="m" ${term.gender === 'm' ? 'selected' : ''}>${esc(t('gloss.genderM'))}</option>
                <option value="f" ${term.gender === 'f' ? 'selected' : ''}>${esc(t('gloss.genderF'))}</option>
                <option value="n" ${term.gender === 'n' ? 'selected' : ''}>${esc(t('gloss.genderN'))}</option>
            </select></td>
            <td><div class="grow" data-val="${esc(term.notes)}"><textarea data-f="notes" rows="1">${esc(term.notes)}</textarea></div></td>
            <td class="cnt ${cnt === 0 ? 'zero' : ''}">${cnt ?? ''}</td>
            <td class="del"><input type="checkbox" class="chk" data-chk="${idx}" ${term.checked ? 'checked' : ''} title="${esc(t('gloss.checkedTitle'))}"><button class="danger" data-del="${idx}" title="${esc(t('gloss.delTitle'))}">✕</button></td>
        </tr>` + modelIssues.map((m, mi) => reviewRow(m, idx, mi)
            // The card a "Duplicates" button opened, right under its finding.
            + (openCard && openCard.row === idx && openCard.mi === mi && people[openCard.gi] ? personCard(people[openCard.gi], openCard.gi) : '')).join('');
    }

    const VERB = { accept: 'rev.accept', handled: 'rev.handled', dismiss: 'rev.dismiss' };
    /** A deciding button: `at` is the attribute that says which finding it is about. */
    const decideButton = (verb, at, title) =>
        `<button type="button" class="${verb === 'accept' ? 'primary' : ''}" data-decides="${verb}" ${at} data-title="${esc(title)}" title="${esc(title)}">${esc(t(VERB[verb]))}</button>`;
    // The finding a link from the monitor came for, marked until the page is left.
    const focusKey = params.get('finding') || '';

    // A model finding gets its own row under the entry rather than a tooltip:
    // it carries a quote from the book, and the quote is the whole reason to
    // believe it. Hiding the evidence behind a hover would defeat the contract
    // that produced it.
    function reviewRow(m, idx, mi) {
        const fix = m.fix
            ? Object.entries(m.fix).map(([f, v]) => `<span class="rv-field">${esc(f)}</span> ${esc(String(v))}`).join('<br>')
            : '';
        const at = `data-at="${idx}:${mi}"`;
        const buttons = [];
        // The same verbs as for a finding of the translation. A merge has no
        // single right result to accept: it is made by hand, then marked done.
        if ((m.action === 'edit' && m.fix) || m.action === 'remove' || (m.action === 'link' && m.linkTo)) {
            buttons.push(decideButton('accept', at, t('gloss.rvAcceptTitle.' + m.action)));
        }
        if (m.action === 'link') buttons.push(`<button data-rvcard="${idx}:${mi}" title="${esc(t('gloss.rvCardTitle'))}">${esc(t('gloss.rvCard'))}</button>`);
        if (m.action === 'merge') buttons.push(`<button data-find="${esc(m.mergeInto || '')}">${esc(t('gloss.rvFind'))}</button>`);
        buttons.push(decideButton('handled', at, t('gloss.rvHandledTitle')), decideButton('dismiss', at, t('gloss.rvDismissTitle')));

        return `<tr class="rv-row${m.key === focusKey ? ' rv-focus' : ''}" data-key="${esc(m.key || '')}"><td colspan="7">
            <div class="rv-head"><span class="rv-action rv-${esc(m.action)}">${esc(t('gloss.rv.' + m.action))}</span>
                ${fromTranslation(m)}${esc(m.detail)}${m.mergeInto ? ` → <b>${esc(m.mergeInto)}</b>` : ''}${m.linkTo ? ` = <b>${esc(m.linkTo)}</b>` : ''}</div>
            <div class="rv-quote">${esc(m.quote)}</div>
            ${fix ? `<div class="rv-fix">${fix}</div>` : ''}
            ${m.removeForms?.length ? `<div class="rv-fix">${esc(t('gloss.rvForms', { list: m.removeForms.join(', ') }))}</div>` : ''}
            <div class="rv-acts">${buttons.join(' ')}</div>
        </td></tr>`;
    }

    // --- People: the forms of one name, decided together ---
    //
    // One card per person: the prime and every form that is linked to it or
    // looks like it (see core/glossary_links.js personGroups). Deciding form by
    // form was the first version, and it was unusable: which entry speaks for
    // the person, which note is best and which gender is right are questions
    // about the whole group, and a row shows one entry at a time.
    //
    // What the person picks on a card is kept here, keyed by the group's
    // prime, until "Apply" writes it into the entries; Save then writes the
    // glossary as usual. The groups themselves come from the server and are
    // refreshed on save, like every other analysis on this screen.
    const cards = new Map();

    const trimmed = v => String(v || '').trim();
    const groupIdx = g => [g.prime, ...g.members.map(m => m.index)];

    function cardState(g) {
        const key = trimmed(terms[g.prime]?.original);
        if (!cards.has(key)) {
            const idxs = groupIdx(g);
            const own = i => (linkOf(terms[i].notes) === null ? trimmed(terms[i].notes) : '');
            cards.set(key, {
                prime: g.prime,
                // A form that could belong to several people starts unticked.
                include: new Set([g.prime, ...g.members.filter(m => m.state !== 'ambiguous').map(m => m.index)]),
                note: own(g.prime) || idxs.map(own).find(Boolean) || '',
                gender: terms[g.prime].gender || idxs.map(i => terms[i].gender).find(Boolean) || '',
            });
        }
        return cards.get(key);
    }

    /** Where a member's link points, if not into this group. */
    function linkedElsewhere(term, idxs) {
        const target = linkOf(term.notes);
        if (target === null) return null;
        return idxs.some(j => trimmed(terms[j].original) === target || trimmed(terms[j].translation) === target) ? null : target;
    }

    function renderPeople(q) {
        const shown = people
            .map((g, gi) => ({ g, gi }))
            .filter(({ g }) => terms[g.prime] && (!q || groupIdx(g).some(i =>
                trimmed(terms[i]?.original).toLowerCase().includes(q) || trimmed(terms[i]?.translation).toLowerCase().includes(q))));
        countEl.textContent = `${shown.length} / ${people.length}`;
        tbody.innerHTML = shown.map(({ g, gi }) => personCard(g, gi)).join('')
            || `<tr><td colspan="7" class="empty-note">${esc(t('gloss.pcNone'))}</td></tr>`;
        updateAsk();
        syncDecisions();
        renderReview();
    }

    function personCard(g, gi) {
        const st = cardState(g);
        const idxs = groupIdx(g).filter(i => terms[i]);
        const head = terms[st.prime];
        const genderName = { m: t('gloss.genderM'), f: t('gloss.genderF'), n: t('gloss.genderN') };
        let anyLinked = false;

        const rows = idxs.map(i => {
            const term = terms[i];
            const member = g.members.find(m => m.index === i);
            const elsewhere = linkedElsewhere(term, idxs);
            const link = linkOf(term.notes);
            if (link !== null && !elsewhere) anyLinked = true;
            const isPrime = i === st.prime;
            const on = isPrime || st.include.has(i);

            // What a person should look at before applying: a form rendered
            // apart from the prime, or a gender the card is about to overrule.
            const trWarn = !isPrime && sameWord(term.original, head.original) && !sameWord(term.translation, head.translation)
                ? ` <span class="pc-warn" title="${esc(t('gloss.pcTrWarn'))}">⚠</span>` : '';
            const gWarn = term.gender && st.gender && term.gender !== st.gender
                ? ` <span class="pc-warn" title="${esc(t('gloss.pcGenderWarn'))}">⚠</span>` : '';
            const tags = (member?.state === 'ambiguous' ? ` <span class="pc-tag" title="${esc(t('gloss.pcAmbiguous'))}">?</span>` : '')
                + (elsewhere ? ` <span class="pc-tag" title="${esc(t('gloss.pcElsewhere'))}">→ ${esc(elsewhere)}</span>` : '');
            const note = link === null && trimmed(term.notes)
                ? `<label class="pc-pick"><input type="radio" name="pn-${gi}" data-pnote="${gi}:${i}" ${trimmed(term.notes) === st.note ? 'checked' : ''}> ${esc(term.notes)}</label>`
                : `<span class="pc-muted">${esc(term.notes || '')}</span>`;

            return `<tr class="${on ? '' : 'pc-off'}">
                <td><input type="radio" name="pp-${gi}" data-pprime="${gi}:${i}" ${isPrime ? 'checked' : ''} ${elsewhere ? 'disabled' : ''}></td>
                <td><input type="checkbox" data-pinc="${gi}:${i}" ${on ? 'checked' : ''} ${isPrime || elsewhere ? 'disabled' : ''}></td>
                <td>${esc(term.original)}${tags}</td>
                <td>${esc(term.translation)}${trWarn}</td>
                <td>${esc(genderName[term.gender] || '')}${gWarn}</td>
                <td class="cnt">${counts[i] ?? ''}</td>
                <td>${note}</td>
            </tr>`;
        }).join('');

        const len = st.note.length;
        const genderOpts = [['', t('gloss.genderNone')], ['m', t('gloss.genderM')], ['f', t('gloss.genderF')], ['n', t('gloss.genderN')]]
            .map(([v, label]) => `<option value="${v}" ${st.gender === v ? 'selected' : ''}>${esc(label)}</option>`).join('');

        return `<tr class="pc-row"><td colspan="7"><div class="pc">
            <table class="pc-table"><thead><tr>
                <th>${esc(t('gloss.pcPrime'))}</th><th>${esc(t('gloss.pcClone'))}</th>
                <th>${esc(t('gloss.colOriginal'))}</th><th>${esc(t('gloss.colTranslation'))}</th>
                <th>${esc(t('gloss.colGender'))}</th><th>#</th><th>${esc(t('gloss.colNotes'))}</th>
            </tr></thead><tbody>${rows}</tbody></table>
            <div class="pc-note">
                <textarea data-pnotebox="${gi}" rows="2" placeholder="${esc(t('gloss.pcNote'))}">${esc(st.note)}</textarea>
                <span class="pc-len${len > noteLimit ? ' over' : ''}" data-plen="${gi}" title="${esc(t('gloss.pcLenTitle', { n: noteLimit }))}">${len}/${noteLimit}</span>
            </div>
            <div class="pc-acts">
                <label>${esc(t('gloss.colGender'))} <select data-pgender="${gi}">${genderOpts}</select></label>
                <button data-pjoin="${gi}">${esc(t('gloss.pcJoin'))}</button>
                <button data-pllm="${gi}" title="${esc(t('gloss.pcLlmTitle'))}">${esc(t('gloss.pcLlm'))}</button>
                <span class="spacer"></span>
                ${anyLinked ? `<button data-punlink="${gi}" data-decides="unlink">${esc(t('gloss.pcUnlink'))}</button>` : ''}
                <button class="primary" data-papply="${gi}" data-decides="card">${esc(t('gloss.pcApply'))}</button>
            </div>
        </div></td></tr>`;
    }

    // Case aside, do two strings share a whole word? The same test the server
    // uses to mark a clone rendered apart from its prime.
    function sameWord(a, b) {
        const words = v => String(v || '').toLowerCase().split(/[\s\-–—.,]+/u).filter(Boolean);
        const wb = words(b);
        return words(a).some(w => wb.includes(w));
    }

    // A card opened from a link finding: the prime the finding names, its
    // group if it has one, and the finding's entry ticked as a clone. A pair
    // like "Captain Zephyr" and "Zephyr" has no group of its own — both are one
    // word once the title is gone, and groups gather around a fuller name — so
    // the card is made for it here rather than looked up.
    let openCard = null;   // { row, mi, gi }

    function openLinkCard(idx, mi) {
        const m = (findings[idx] || []).filter(isModel)[mi];
        const head = terms.findIndex(x => trimmed(x.original) === trimmed(m?.linkTo));
        if (!m || head < 0) return;
        let gi = people.findIndex(g => g.prime === head);
        if (gi < 0) { people.push({ prime: head, members: [] }); gi = people.length - 1; }
        const g = people[gi];
        if (!g.members.some(x => x.index === idx)) g.members.push({ index: idx, state: 'suggested' });
        cardState(g).include.add(idx);
        openCard = { row: idx, mi, gi };
        renderRows();
    }

    async function applyCard(gi) {
        const g = people[gi];
        const st = cardState(g);
        const idxs = groupIdx(g).filter(i => terms[i]);
        const head = terms[st.prime];
        const name = trimmed(head.original);
        const inGroup = i => linkOf(terms[i].notes) !== null && !linkedElsewhere(terms[i], idxs);
        const done = await decide({ change: () => {
        head.notes = st.note.trim();
        head.gender = st.gender || null;
        for (const i of idxs) {
            if (i === st.prime || linkedElsewhere(terms[i], idxs)) continue;
            if (st.include.has(i)) terms[i].notes = `= ${trimmed(head.original)}`;
            else if (inGroup(i)) terms[i].notes = '';     // unticked: no longer this person
            if (findings[i]) findings[i] = findings[i].filter(x => !isHint(x));
        }
        // Link findings about these forms are answered by the card.
        for (const i of idxs) {
            if (findings[i]) findings[i] = findings[i].filter(x => !(isModel(x) && x.action === 'link'));
        }
        if (openCard?.gi === gi) openCard = null;
        } });
        if (done) toast(t('gloss.pcApplied', { name }), 'ok');
    }

    // Rows are addressed by index, so a row added or deleted in the table has
    // to move the groups with it — the same reason findings are spliced.
    function reindexPeople(map) {
        people = people
            .filter(g => map(g.prime) >= 0)
            .map(g => ({ prime: map(g.prime), members: g.members.filter(m => map(m.index) >= 0).map(m => ({ ...m, index: map(m.index) })) }));
        cards.clear();
        openCard = null;
    }

    tbody.addEventListener('change', (e) => {
        const d = e.target.dataset;
        const [gi, i] = String(d.pprime || d.pinc || d.pnote || '').split(':').map(Number);
        if (d.pprime !== undefined) { const st = cardState(people[gi]); st.prime = i; st.include.add(i); }
        else if (d.pinc !== undefined) { const st = cardState(people[gi]); if (e.target.checked) st.include.add(i); else st.include.delete(i); }
        else if (d.pnote !== undefined) cardState(people[gi]).note = trimmed(terms[i].notes);
        else if (d.pgender !== undefined) cardState(people[+d.pgender]).gender = e.target.value;
        else return;
        renderRows();
    });

    // The review banner: when it was made and by which model, plus the
    // proposals that belong to no existing row — terms the book uses that the
    // glossary never got. Those have nowhere to be marked, so they live here.
    function renderReview() {
        const box = document.getElementById('g-review');
        if (!box) return;
        if (!review) { box.innerHTML = ''; return; }

        const when = review.generatedAt ? new Date(review.generatedAt).toLocaleString() : '';
        // Which review this is and what the model made of the glossary as a
        // whole, above the findings. A review saved before either existed has
        // neither, and the line is left out rather than filled with dashes.
        const grade = [
            review.round ? t('gloss.rvRound', { n: review.round }) : null,
            review.score != null ? t('gloss.rvScore', { score: review.score }) : null,
        ].filter(Boolean).join(' · ');
        const gradeLine = grade
            ? `<div class="rv-grade"><b>${esc(grade)}</b>${review.summary ? ` — ${esc(review.summary)}` : ''}</div>`
            : '';
        const all = acceptable();
        const acceptAll = all.count
            ? ` <button id="rv-accept-all" class="primary" data-decides="all" data-title="${esc(t('gloss.rvAcceptAllTitle'))}" title="${esc(t('gloss.rvAcceptAllTitle'))}">${esc(t('gloss.rvAcceptAll', { n: all.count }))}</button>` : '';
        // Which call these findings came from: the review, the check against an
        // earlier book, or the pruning all leave them in the same place.
        const barKey = { reference: 'gloss.rvBarReference', prune: 'gloss.rvBarPrune' }[review.source] || 'gloss.rvBar';
        const head = gradeLine + `<div class="rv-bar">${esc(t(barKey, {
            n: countOutstanding(), total: review.total, model: review.model || '—', when, reference: review.reference || '—' }))}${acceptAll}</div>
            <div id="rv-block" class="rv-block" hidden></div>`;
        const adds = (review.additions || []).map((a, i) => `
            <div class="rv-add${a.key === focusKey ? ' rv-focus' : ''}" data-key="${esc(a.key || '')}">
                <div class="rv-head"><span class="rv-action rv-add-tag">${esc(t('gloss.rv.add'))}</span>
                    ${fromTranslation(a)}<b>${esc(a.fix?.original || '')}</b> → ${esc(a.fix?.translation || '')} — ${esc(a.problem)}</div>
                <div class="rv-quote">${esc(a.quote)}</div>
                <div class="rv-acts">${a.fix?.original ? decideButton('accept', `data-add="${i}"`, t('gloss.rvAcceptTitle.add')) : ''}
                    ${decideButton('handled', `data-add="${i}"`, t('gloss.rvHandledTitle'))}
                    ${decideButton('dismiss', `data-add="${i}"`, t('gloss.rvDismissTitle'))}</div>
            </div>`).join('');
        // Where the passport and the glossary disagree and the passport is wrong:
        // its text whole, with what changes marked.
        const parts = (review.passport || []).map((f, i) => `
            <div class="rv-add${f.key === focusKey ? ' rv-focus' : ''}" data-key="${esc(f.key)}">
                <div class="rv-head"><span class="rv-action rv-add-tag">${esc(t('gloss.rv.passport'))}</span>
                    <b>${esc(t('gloss.rvPart.' + f.part, { name: f.entry }))}</b> — ${esc(f.problem)}</div>
                <div class="rv-quote">${esc(f.quote)}</div>
                ${f.runs.length ? `<div class="rv-fix rv-diff">${f.runs.map(r => `<span class="d-${r.op}">${esc(r.text)}</span>`).join('')}</div>` : ''}
                ${f.gender ? `<div class="rv-fix"><span class="rv-field">gender</span> ${esc(f.gender)}</div>` : ''}
                <div class="rv-acts">${decideButton('accept', `data-part="${i}"`, t('gloss.rvAcceptTitle.passport'))}
                    ${decideButton('handled', `data-part="${i}"`, t('gloss.rvHandledTitle'))}
                    ${decideButton('dismiss', `data-part="${i}"`, t('gloss.rvDismissTitle'))}</div>
            </div>`).join('');
        // What has been closed, folded away: read, and taken back one by one.
        const decided = review.decided || [];
        const wasOpen = document.getElementById('rv-decided')?.open;
        const closed = decided.length ? `<details id="rv-decided" class="usage-details rev-dismissed" ${wasOpen ? 'open' : ''}>
            <summary>${esc(t('rev.decidedHeading', { n: decided.length }))}</summary>
            <div>${decided.map(d => `<div class="rev-item"><div class="rev-head">
                <span class="badge">${esc(t('rev.closed.' + d.closed))}</span>
                <span class="rv-action rv-${esc(d.action)}">${esc(t('gloss.rv.' + d.action))}</span>
                <b>${esc(d.entry)}</b> <span>${esc(d.detail || '')}</span><span class="spacer"></span>
                <button type="button" data-decides="restore" data-restore="${esc(d.key)}">${esc(t('rev.restore'))}</button>
            </div></div>`).join('')}
            ${decided.length > 1 ? `<div class="chat-row"><span class="spacer"></span><button type="button" data-decides="restoreAll">${esc(t('rev.restoreAll'))}</button></div>` : ''}</div>
        </details>` : '';
        box.innerHTML = head + (adds || parts ? `<div class="rv-adds">${parts}${adds}</div>` : '') + closed;
        syncDecisions();
    }

    // The rows a removal takes: the entry, and the word's other forms with it.
    const removedRows = (idx, m) => {
        const gone = new Set(m.removeForms || []);
        return terms.map((_, i) => i).filter(i => i === idx || gone.has(terms[i].original));
    };
    // From the bottom up, so the indices still to come stay right.
    const removeRows = (rows) => { for (const i of [...rows].sort((a, b) => b - a)) removeRow(i); };

    // Every proposal that can be taken without a judgement only a person can
    // make. Left for a person: a merge, which has no single right result, and a
    // link where both entries carry a note of their own — taking it would drop
    // the clone's note, and the one-by-one button asks before it does. And a
    // correction to the passport: a whole text rewritten, to be read first.
    function acceptable() {
        const edits = [], removes = [], links = [];
        let manual = review?.passport?.length || 0;
        findings.forEach((list, idx) => {
            for (const m of (list || []).filter(isModel)) {
                if (m.action === 'edit' && m.fix) edits.push([idx, m]);
                else if (m.action === 'remove') removes.push(...removedRows(idx, m).map(i => [i, m]));
                else if (m.action === 'link' && m.linkTo) {
                    const head = terms.find(x => trimmed(x.original) === trimmed(m.linkTo));
                    const note = linkOf(terms[idx].notes) === null ? trimmed(terms[idx].notes) : '';
                    if (head && note && trimmed(head.notes)) manual++;
                    else links.push([idx, m]);
                } else manual++;
            }
        });
        const adds = (review?.additions || []).filter(a => a?.fix?.original);
        // An entry asked both to change and to go is removed: the edit would be
        // to a row that is no longer there.
        const removed = new Set(removes.map(([idx]) => idx));
        const live = ([idx]) => !removed.has(idx);
        return {
            edits: edits.filter(live), links: links.filter(live), removes: [...removed], adds, manual,
            count: edits.filter(live).length + links.filter(live).length + removed.size + adds.length,
        };
    }

    // What accepting one finding does to the glossary on the page. A person's
    // decision on the entry marks it checked: the next assessment leaves it be.
    function applyEdit(idx, m) {
        Object.assign(terms[idx], m.fix, { checked: true });
        findings[idx] = findings[idx].filter(x => x !== m);
    }

    function applyLink(idx, m) {
        const term = terms[idx];
        const head = terms.find(x => trimmed(x.original) === trimmed(m.linkTo));
        const note = linkOf(term.notes) === null ? trimmed(term.notes) : '';
        // The form's note and gender become the main entry's where that has
        // none — the model often keeps the entry with the thinner dossier.
        if (head && note && !trimmed(head.notes)) head.notes = note;
        if (head && !head.gender && term.gender) head.gender = term.gender;
        term.notes = `= ${trimmed(m.linkTo)}`;
        term.checked = true;
        findings[idx] = findings[idx].filter(x => x !== m && !isHint(x));
    }

    // Findings are indexed like the glossary, so they move with it — otherwise
    // every marker below a deleted row points one entry too far down.
    function removeRow(idx) {
        terms.splice(idx, 1);
        counts.splice(idx, 1);
        findings.splice(idx, 1);
        reindexPeople(i => (i === idx ? -1 : i > idx ? i - 1 : i));
    }

    function applyAdd(a) {
        terms.unshift({
            original: a.fix.original, translation: a.fix.translation || '',
            type: a.fix.type || 'name', gender: a.fix.gender || null, notes: a.fix.notes || '',
        });
        counts.unshift(null);
        findings.unshift([]);
        reindexPeople(j => j + 1);
        review.additions = review.additions.filter(x => x !== a);
    }

    async function acceptAll() {
        const all = acceptable();
        if (!all.count) return;
        if (!await ask({ confirm: t('rev.accept'), text: t('gloss.rvAcceptAllConfirm', {
            edit: all.edits.length, link: all.links.length, remove: all.removes.length, add: all.adds.length, manual: all.manual,
        }) })) return;
        const done = await decide({ change: () => {
            for (const [idx, m] of all.edits) applyEdit(idx, m);
            for (const [idx, m] of all.links) applyLink(idx, m);
            removeRows(all.removes);
            // Last: each one moves every row down by one.
            for (const a of [...all.adds].reverse()) applyAdd(a);
        } });
        if (done) toast(t('gloss.rvAcceptedAll', { n: all.count }), 'ok');
    }

    /** One finding about an entry, by its row and place: accepted, done or dismissed. */
    async function decideRow(verb, idx, mi) {
        const m = (findings[idx] || []).filter(isModel)[mi];
        if (!m) return;
        if (verb === 'accept') {
            if (m.action === 'remove') { await decide({ change: () => removeRows(removedRows(idx, m)) }); return; }
            if (m.action === 'edit' && m.fix) { await decide({ change: () => applyEdit(idx, m) }); return; }
            if (m.action !== 'link' || !m.linkTo) return;
            const head = terms.find(x => trimmed(x.original) === trimmed(m.linkTo));
            const note = linkOf(terms[idx].notes) === null ? trimmed(terms[idx].notes) : '';
            // Where both have a note, the form's is shown before it goes: it
            // stops reaching the translator.
            if (note && trimmed(head?.notes) && !await ask({ text: t('gloss.rvLinkConfirm', { note, prime: m.linkTo }), confirm: t('gloss.rvLink') })) return;
            await decide({ change: () => applyLink(idx, m) });
            return;
        }
        await decide({
            // Rejecting is a decision on the entry too, and a reworded finding
            // would slip past the dismissal, which matches by text. Not a
            // rejected removal: that says "keep it", not "it is right".
            change: () => {
                if (m.action !== 'remove') terms[idx].checked = true;
                findings[idx] = findings[idx].filter(x => x !== m);
                noteClosed(verb, { key: m.key, action: m.action, entry: terms[idx].original, detail: m.detail });
            },
            close: { key: m.key, action: verb },
        });
    }

    async function decideAddition(verb, a) {
        if (!a) return;
        if (verb === 'accept') { if (a.fix?.original) await decide({ change: () => applyAdd(a) }); return; }
        const done = await decide({ close: { key: a.key, action: verb } });
        if (!done) return;
        review.additions = review.additions.filter(x => x !== a);
        noteClosed(verb, { key: a.key, action: 'add', entry: a.fix?.original || '', detail: a.problem });
        renderReview();
        updateAsk();
    }

    /** A finding about the passport. Accepted, it is the server that writes it. */
    async function decidePart(verb, f) {
        if (!f || !await decide({ close: { key: f.key, action: verb } })) return;
        review.passport = review.passport.filter(x => x !== f);
        if (verb === 'accept') toast(t('gloss.rvPassportDone'), 'ok');
        else noteClosed(verb, { key: f.key, action: 'passport', entry: f.entry, detail: f.problem });
        renderReview();
        updateAsk();
    }

    /** Put a finding just closed on the list it can be taken back from. */
    function noteClosed(verb, d) {
        if (review) review.decided = [...(review.decided || []), { ...d, closed: verb === 'dismiss' ? 'dismissed' : 'handled' }];
    }

    document.getElementById('g-review').addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-decides]');
        if (!btn) return;
        const verb = btn.dataset.decides;
        if (verb === 'all') { await acceptAll(); return; }
        if (verb === 'restore' || verb === 'restoreAll') {
            if (await decide({ close: { key: btn.dataset.restore, action: verb } })) await refresh();
            return;
        }
        if (btn.dataset.part != null) { await decidePart(verb, review.passport[+btn.dataset.part]); return; }
        await decideAddition(verb, review.additions[+btn.dataset.add]);
    });

    // The assessment: sent the way the book's tabs say, or carried by hand.
    await createBookCallPanel(prefix, 'glossary', {
        el: document.getElementById('g-bookcall'),
        title: t('bc.heading', { stage: t('ph.assessGlossary') }),
        purpose: t('bc.purpose.glossary'),
        runId: 'g-ask',
        runLabel: t('gloss.ask'),
        run: runAsk,
        onDone: () => renderGlossary(prefix),
        afterDraw: () => updateAsk(),
    });

    const issuesBox = document.getElementById('g-issues');
    if (issuesBox) issuesBox.addEventListener('change', () => { rowFilter = issuesBox.value; renderRows(); });

    const sortBox = document.getElementById('g-sort');
    if (sortBox) sortBox.addEventListener('change', () => { rowSort = sortBox.value; renderRows(); });

    tbody.addEventListener('input', (e) => {
        if (e.target.dataset.pnotebox !== undefined) {
            // One line, like any note: it becomes one line of the cheat sheet.
            const gi = +e.target.dataset.pnotebox;
            const st = cardState(people[gi]);
            st.note = e.target.value.replace(/[\r\n]+/g, ' ');
            const len = tbody.querySelector(`[data-plen="${gi}"]`);
            if (len) { len.textContent = `${st.note.length}/${noteLimit}`; len.classList.toggle('over', st.note.length > noteLimit); }
            return;
        }
        const tr = e.target.closest('tr');
        const f = e.target.dataset.f;
        if (!tr || !f) return;
        const term = terms[+tr.dataset.idx];

        if (f === 'notes') {
            // A note is one line of the translator's cheat sheet, where entries
            // are separated by newlines — so a pasted line break would split one
            // note into two and misalign everything after it. The field wraps
            // for reading; it does not hold multiple lines.
            if (/[\r\n]/.test(e.target.value)) {
                const at = e.target.selectionStart;
                e.target.value = e.target.value.replace(/[\r\n]+/g, ' ');
                e.target.setSelectionRange(at, at);
            }
            // Hand the text to the hidden copy that sizes the row.
            e.target.parentElement.dataset.val = e.target.value;
        }

        // A clone names its prime by the prime's original or translation, so
        // renaming the prime would silently cut every clone loose. The links
        // follow the edit keystroke by keystroke, on screen too.
        if ((f === 'original' || f === 'translation') && term.type === 'name') {
            const was = String(term[f] || '').trim();
            const now = e.target.value.trim();
            if (was && now && was !== now) {
                terms.forEach((other, j) => {
                    if (other === term || linkOf(other.notes) !== was) return;
                    other.notes = `= ${now}`;
                    const box = tbody.querySelector(`tr[data-idx="${j}"] textarea[data-f="notes"]`);
                    if (box) { box.value = other.notes; box.parentElement.dataset.val = other.notes; }
                });
            }
        }

        term[f] = f === 'gender' && e.target.value === '' ? null : e.target.value;
        markDirty();
    });

    // Enter would grow the field by a line that is about to be stripped anyway.
    tbody.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.target.dataset.f === 'notes' || e.target.dataset.pnotebox !== undefined)) e.preventDefault();
    });

    // Checked by a person: the next review may not change the entry
    // (core/glossary_review.js verifyFindings). Off removes the field, so an
    // unticked glossary stays byte for byte what it was.
    tbody.addEventListener('change', (e) => {
        const i = e.target.dataset.chk;
        if (i === undefined) return;
        if (e.target.checked) terms[+i].checked = true;
        else delete terms[+i].checked;
        markDirty();
        renderFilter();
    });

    tbody.addEventListener('click', async (e) => {
        const { del, find, pjoin, pllm, papply, punlink, rvcard, decides, at } = e.target.dataset;

        if (at !== undefined) { await decideRow(decides, ...at.split(':').map(Number)); return; }

        if (rvcard !== undefined) {
            const [idx, mi] = rvcard.split(':').map(Number);
            if (openCard && openCard.row === idx && openCard.mi === mi) { openCard = null; renderRows(); return; }
            openLinkCard(idx, mi);
            return;
        }

        if (papply !== undefined) { await applyCard(+papply); return; }

        if (pjoin !== undefined) {
            // Free and immediate: every distinct note of the ticked forms, the
            // chosen one first. Usually too long, but a start to cut down from.
            const g = people[+pjoin];
            const st = cardState(g);
            const notes = [st.note, ...groupIdx(g).filter(i => st.include.has(i) || i === st.prime)
                .map(i => (linkOf(terms[i].notes) === null ? trimmed(terms[i].notes) : ''))];
            st.note = [...new Set(notes.filter(Boolean))].join('; ');
            renderRows();
            return;
        }

        if (pllm !== undefined) {
            const g = people[+pllm];
            const st = cardState(g);
            const entries = groupIdx(g).filter(i => st.include.has(i) || i === st.prime)
                .map(i => ({ original: terms[i].original, translation: terms[i].translation,
                    notes: linkOf(terms[i].notes) === null ? terms[i].notes : '' }))
                .filter(x => trimmed(x.notes));
            if (!entries.length) { toast(t('gloss.pcNoNotes'), 'error'); return; }
            e.target.disabled = true;
            e.target.textContent = t('gloss.pcLlmBusy');
            api(`/api/projects/${encodeURIComponent(prefix)}/glossary/merge-note`, { method: 'POST', body: { entries } })
                .then(r => { st.note = r.note; })
                .catch(err => toast(t('gloss.pcLlmError', { msg: err.message }), 'error'))
                .finally(() => renderRows());
            return;
        }

        if (punlink !== undefined) {
            const g = people[+punlink];
            const idxs = groupIdx(g);
            await decide({ change: () => {
                for (const i of idxs) {
                    if (linkOf(terms[i].notes) !== null && !linkedElsewhere(terms[i], idxs)) terms[i].notes = '';
                }
                cards.delete(trimmed(terms[g.prime].original));
            } });
            return;
        }

        if (del !== undefined) {
            removeRow(+del);
            markDirty();
            renderFilter();
            renderRows();
            return;
        }

        if (find !== undefined) {
            const box = document.getElementById('g-search');
            box.value = find;
            filter = find;
            rowFilter = 'all';
            const sel = document.getElementById('g-issues');
            if (sel) sel.value = 'all';
            renderRows();
        }
    });

    document.getElementById('g-search').addEventListener('input', (e) => {
        filter = e.target.value;
        renderRows();
    });

    /** Send the assessment the way the book's tabs say (`route`). */
    async function runAsk(route) {
        if (!askState().ok) return;
        const total = (estimate.bookTokens || 0) + (estimate.glossaryTokens || 0);
        if (!await ask(t('gloss.askConfirm', { n: fmtNum(total) }))) return;

        asking = true;
        updateAsk();
        let res;
        try {
            res = await api('/api/run', { method: 'POST', body: { prefix, stage: 'glossary', ...(route ? { route } : {}) } });
        } catch (e) {
            asking = false;
            updateAsk();
            throw new Error(t('gloss.askError', { msg: e.message }));
        }
        if (res?.tooLarge) {
            asking = false;
            updateAsk();
            throw new Error(t('mon.tooLargeForApi', { stage: t('ph.assessGlossary'), tokens: fmtNum(res.tokens), budget: fmtNum(res.budget) }));
        }
        toast(t('gloss.askStarted'), 'ok');
        watchAsk();
    }

    // The stage runs as a detached process, so its progress has to be read back.
    // The editor stays where it is: the point of running it from here is not to
    // be sent to the monitor and back.
    function watchAsk() {
        const note = document.getElementById('g-ask-note');
        const timer = setInterval(async () => {
            let job;
            try { job = await api(`/api/projects/${encodeURIComponent(prefix)}/job`); }
            catch { return; }   // a hiccup in polling is not a failed run

            const last = (job.log || []).filter(Boolean).slice(-1)[0] || '';
            if (note) note.textContent = last.replace(/^\d\d:\d\d:\d\d /, '').replace(/^\[[^\]]+\]\s*/, '').slice(0, 90);
            if (job.running) return;

            clearInterval(timer);
            asking = false;
            if (note) note.textContent = '';
            if (job.exitCode) {
                updateAsk();
                toast(t('gloss.askFailed'), 'error');
                return;
            }
            await refresh();
            updateAsk();
            toast(t('gloss.askDone', { n: review?.outstanding ?? 0 }), 'ok');
        }, 2000);

        cleanupTimers.push(() => clearInterval(timer));
    }

    // --- The reference check and the pruning ---
    //
    // The monitor's chat card, run from here: they work on the glossary, so
    // their findings land in this editor and the editor is where they belong,
    // whichever way the book is translated. Both read the saved glossary when
    // their requests are built, so the card is shut while there are unsaved
    // edits, as the review's button is.
    const chatPanel = document.getElementById('g-chat-panel');
    const chatCard = document.getElementById('g-chat-card');
    const chatNote = document.getElementById('g-chat-note');
    const chatRoute = createChatRoute(prefix, {
        el: chatCard,
        summary: () => null,
        selected: () => chatStage,
        appendSeparator: () => {},
        onChange: () => {},
        anyMode: true,
        onJobStarted: () => watchChat(),
    });

    // Looked up rather than taken from the constants above: the rows are drawn,
    // and updateAsk called, before this part of the page is wired.
    function updateChatButtons() {
        const busy = asking || running || chatBusy;
        document.querySelectorAll('[data-chat-stage]').forEach(b => {
            b.disabled = busy && b.dataset.chatStage !== chatStage;
            b.classList.toggle('primary', b.dataset.chatStage === chatStage);
        });
        const card = document.getElementById('g-chat-card');
        const note = document.getElementById('g-chat-note');
        if (card) card.inert = dirty;
        if (note && !chatBusy) note.textContent = dirty ? t('gloss.askDirtyTitle') : '';
    }

    function closeChat() {
        chatStage = null;
        chatPanel.hidden = true;
        chatCard.innerHTML = '';
        updateAsk();
    }

    document.querySelectorAll('[data-chat-stage]').forEach(b => b.addEventListener('click', async () => {
        const stage = b.dataset.chatStage;
        if (chatStage === stage) { closeChat(); return; }
        chatStage = stage;
        chatPanel.hidden = false;
        document.getElementById('g-chat-title').textContent = t(STAGE_LABEL[stage]);
        chatCard.innerHTML = `<div class="loading">${esc(t('common.loading'))}</div>`;
        updateAsk();
        await chatRoute.load();
        chatRoute.draw();
        chatRoute.loadDelivery();
    }));
    document.getElementById('g-chat-close').addEventListener('click', closeChat);

    // The tools run as detached jobs; the card carries Start on (build, send,
    // apply) once told each one has ended, and the findings are read back
    // after the last.
    let chatTimer = null;
    function watchChat() {
        if (chatTimer) return;
        chatBusy = true;
        updateAsk();
        chatTimer = setInterval(async () => {
            let job;
            try { job = await api(`/api/projects/${encodeURIComponent(prefix)}/job`); }
            catch { return; }   // a hiccup in polling is not a failed run
            const last = (job.log || []).filter(Boolean).slice(-1)[0] || '';
            const line = last.replace(/^\d\d:\d\d:\d\d /, '').replace(/^\[[^\]]+\]\s*/, '').slice(0, 140);
            chatNote.textContent = line;
            if (job.running) return;

            clearInterval(chatTimer);
            chatTimer = null;
            chatBusy = false;
            // A failed command says why on its last line; that stays in view.
            if (!job.exitCode) chatNote.textContent = '';
            else toast(t('gloss.chatFailed', { msg: line }), 'error');
            await chatRoute.onJobEnd(job.exitCode ?? 0);
            await refresh();
            updateAsk();
        }, 2000);
        cleanupTimers.push(() => { clearInterval(chatTimer); chatTimer = null; });
    }

    document.getElementById('g-add').addEventListener('click', () => {
        terms.unshift({ original: '', translation: '', type: 'name', gender: null, notes: '' });
        counts.unshift(null);
        findings.unshift([]);
        reindexPeople(j => j + 1);
        markDirty();
        renderRows();
        tbody.querySelector('input')?.focus();
    });

    // --- Import from another book of the series ---
    //
    // The server plans against the glossary on disk, so unsaved edits would be
    // planned around as if they did not exist; the panel asks for a save first.
    // Applying changes only this page: the usual Save writes it, and leaving
    // without saving asks, as for any edit.
    const importPanel = document.getElementById('g-import-panel');
    const closeImport = () => { importPanel.hidden = true; importPanel.innerHTML = ''; };

    async function openImport() {
        if (dirty) { toast(t('gloss.importSaveFirst'), 'error'); return; }
        let list;
        try { list = await api(`/api/projects/${encodeURIComponent(prefix)}/glossary/import-sources`); }
        catch (e) { toast(e.message, 'error'); return; }
        importPanel.hidden = false;
        importPanel.innerHTML = `<div class="title">${esc(t('gloss.importHeading'))}</div>
            <div class="cfg-hint">${esc(t('gloss.importHint', { lang: list.language }))}</div>
            ${list.sources.length ? `<div class="row" style="margin:8px 0">
                <select id="g-import-from">${list.sources.map(x =>
                    `<option value="${esc(x.prefix)}">${esc(x.prefix)} (${esc(t('gloss.importTerms', { n: x.terms }))})</option>`).join('')}</select>
                <button id="g-import-preview" class="primary">${esc(t('gloss.importPreview'))}</button>
                <button id="g-import-close">${esc(t('rev.err.close'))}</button>
            </div>` : `<div class="cfg-hint" style="margin:8px 0">${esc(t('gloss.importNone'))}</div>
                <button id="g-import-close">${esc(t('rev.err.close'))}</button>`}
            <div id="g-import-plan"></div>`;
        document.getElementById('g-import-close').addEventListener('click', closeImport);
        document.getElementById('g-import-preview')?.addEventListener('click', previewImport);
    }

    async function previewImport() {
        const from = document.getElementById('g-import-from').value;
        const box = document.getElementById('g-import-plan');
        box.innerHTML = `<div class="cfg-hint">${esc(t('common.loading'))}</div>`;
        let plan;
        try { plan = await api(`/api/projects/${encodeURIComponent(prefix)}/glossary/import-preview?from=${encodeURIComponent(from)}`); }
        catch (e) { box.innerHTML = `<div class="cfg-hint">${esc(t('common.error', { msg: e.message }))}</div>`; return; }

        // The series' rendering is the default: consistency across the books is
        // what the import is for.
        const conflicts = plan.conflicts.map((c, i) => `<tr>
            <td>${esc(c.original)}</td>
            <td><label><input type="radio" name="g-imp-${i}" value="mine"> ${esc(c.current.translation || '—')}</label></td>
            <td><label><input type="radio" name="g-imp-${i}" value="series" checked> ${esc(c.incoming.translation || '—')}</label></td>
        </tr>`).join('');
        const nothing = !plan.add.length && !plan.conflicts.length && !plan.fill.length;
        box.innerHTML = `<div class="cfg-hint" style="margin:8px 0">${esc(t('gloss.importSummary', {
                add: plan.add.length, conflicts: plan.conflicts.length, fill: plan.fill.length,
                same: plan.same, absent: plan.absent }))}${plan.primes ? ' ' + esc(t('gloss.importPrimes', { n: plan.primes })) : ''}</div>
            ${plan.add.length ? `<details style="margin:8px 0"><summary>${esc(t('gloss.importNew', { n: plan.add.length }))}</summary>
                <div style="max-height:260px;overflow:auto">${plan.add.map((e, i) => `<label style="display:block">
                    <input type="checkbox" data-imp-add="${i}" checked> ${esc(e.original)} → ${esc(e.translation || '—')}
                    <span class="cfg-hint">${esc(e.notes || '')}</span></label>`).join('')}</div></details>` : ''}
            ${conflicts ? `<table class="glossary" style="margin:8px 0"><thead><tr>
                <th>${esc(t('gloss.colOriginal'))}</th><th>${esc(t('gloss.importMine'))}</th><th>${esc(t('gloss.importSeries', { from }))}</th>
            </tr></thead><tbody>${conflicts}</tbody></table>` : ''}
            ${nothing ? '' : `<button id="g-import-apply" class="primary">${esc(t('gloss.importApply'))}</button>`}`;

        document.getElementById('g-import-apply')?.addEventListener('click', () => {
            let replaced = 0;
            plan.conflicts.forEach((c, i) => {
                if (box.querySelector(`input[name="g-imp-${i}"]:checked`)?.value !== 'series') return;
                const entry = terms[c.index];
                entry.translation = c.incoming.translation;
                if (!entry.gender && c.incoming.gender) entry.gender = c.incoming.gender;
                entry.from = from;
                replaced++;
            });
            for (const f of plan.fill) Object.assign(terms[f.index], f.fields);
            const chosen = plan.add.filter((_, i) => box.querySelector(`[data-imp-add="${i}"]`)?.checked);
            for (const e of chosen) {
                terms.push({ ...e, from });
                counts.push(null);
                findings.push([]);
            }
            markDirty();
            renderFilter();
            renderRows();
            closeImport();
            toast(t('gloss.importDone', { add: chosen.length, replaced, fill: plan.fill.length }), 'ok');
        });
    }

    document.getElementById('g-import').addEventListener('click', openImport);

    document.getElementById('g-save').addEventListener('click', async () => {
        const cleaned = terms.filter(t => (t.original || '').trim());
        try {
            const r = await api(`/api/projects/${encodeURIComponent(prefix)}/glossary`, { method: 'PUT', body: cleaned });
            dirty = false;
            dirtyEl.hidden = true;
            savedTerms = snapshot();
            updateReach();
            toast(t('gloss.saved', { count: r.count }), 'ok');
            // Findings resolve against the saved glossary, so those answered by
            // hand drop out here, and the rest can be decided again.
            await refresh();
            refreshTabCounts();
        } catch (e) {
            toast(t('gloss.saveError', { msg: e.message }), 'error');
        }
    });

    renderFilter();
    renderRows();
    // Come for one finding: shown among the findings, wherever its row is.
    if (focusKey) {
        const at = () => app.querySelector(`[data-key="${CSS.escape(focusKey)}"]`);
        if (!at() && findings.some(list => (list || []).some(f => f.key === focusKey))) {
            rowFilter = 'model';
            if (issuesBox) issuesBox.value = 'model';
            renderRows();
            while (!at() && view.shown < view.rows.length) drawMore();
        }
        // Already in the glossary, or decided earlier: said, not left to be looked for.
        if (at()) at().scrollIntoView({ block: 'center' });
        else toast(t('gloss.focusGone'));
    }

    setCleanup(() => {
        // The poll outlives the page otherwise, and would keep writing into
        // elements that no longer exist.
        for (const stop of cleanupTimers) stop();
        cleanupTimers.length = 0;
    });
    guardLeaving(() => dirty, t('gloss.leaveConfirm'));
}
