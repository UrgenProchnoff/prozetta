/* Book: export metadata and the FB2 download. */

import { app, esc, api, toast, fmtDate, fmtNum, setCrumbs, crumbBook, crumbHome, setBookTabs, setHelp } from '../ui/core.js';
import { setCleanup, guardLeaving } from '../ui/router.js';
import { createBookCallPanel } from '../ui/bookcall.js';
import { t } from '../i18n.js';
import { ask } from '../ui/dialog.js';

export async function renderBook(prefix) {
    setCrumbs(`${crumbHome()} / ${crumbBook(prefix)}`);
    setBookTabs(prefix, 'book');
    setHelp('book');
    app.innerHTML = `<div class="loading">${esc(t('common.loading'))}</div>`;

    let meta, summary = null;
    try { meta = await api(`/api/projects/${encodeURIComponent(prefix)}/book-meta`); }
    catch (e) { app.innerHTML = `<div class="loading">${esc(t('common.error', { msg: e.message }))}</div>`; return; }
    try { summary = await api(`/api/projects/${encodeURIComponent(prefix)}/summary`); } catch { /* optional */ }

    const done = summary ? summary.statuses.success + summary.statuses.best_effort : 0;
    const coverUrl = () => `/api/projects/${encodeURIComponent(prefix)}/cover?ts=${Date.now()}`;

    app.innerHTML = `
        <div class="toolbar"><h2 style="margin:0">${esc(t('book.heading'))}: ${esc(prefix)}</h2></div>
        <div class="card book-card">
            <div class="book-layout">
                <div class="book-cover">
                    <div id="b-cover-box" class="cover-box">
                        ${meta.hasCover ? `<img id="b-cover-img" src="${esc(coverUrl())}" alt="">`
                                        : `<span class="cover-none">${esc(t('book.coverNone'))}</span>`}
                    </div>
                    <div class="row">
                        <button id="b-cover-upload" class="btn">${esc(t('book.coverUpload'))}</button>
                        <button id="b-cover-delete" class="btn danger" ${meta.hasCover ? '' : 'hidden'}>${esc(t('book.coverDelete'))}</button>
                        <input id="b-cover-input" type="file" accept="image/jpeg,image/png" hidden>
                    </div>
                    <div class="cfg-hint">${esc(t('book.coverHint'))}</div>
                </div>
                <div class="book-fields">
                    <label>${esc(t('book.titleLabel'))}
                        <input id="b-title" type="text" maxlength="300" placeholder="${esc(prefix)}" value="${esc(meta.title)}">
                    </label>
                    ${meta.proposed?.title && meta.title === meta.proposed.title
                        ? `<div class="cfg-hint">${esc(t('book.titleFrom.' + (meta.proposed.titleSource === 'published' ? 'published' : 'translated')))}</div>` : ''}
                    <label>${esc(t('book.authorLabel'))}
                        <input id="b-author" type="text" maxlength="300" placeholder="${esc(t('book.authorPlaceholder'))}" value="${esc(meta.author)}">
                    </label>
                    <label>${esc(t('book.annotationLabel'))}
                        <textarea id="b-annotation" rows="5" maxlength="3000"
                                  placeholder="${esc(t('book.annotationPlaceholder'))}">${esc(meta.annotation)}</textarea>
                    </label>
                    <div class="cfg-hint">${esc(t('book.hint'))}</div>
                    <div class="row">
                        <button id="b-save" class="primary">${esc(t('common.save'))}</button>
                    </div>
                </div>
            </div>
        </div>
        <div class="row" style="margin-top:14px">
            <a id="b-dl-fb2" class="btn primary ${done ? '' : 'disabled'}" href="/api/projects/${encodeURIComponent(prefix)}/output?format=fb2"
               title="${done ? '' : esc(t('mon.downloadDisabled'))}">${esc(t('book.downloadFb2'))}</a>
            <a id="b-dl-txt" class="btn ${done ? '' : 'disabled'}" href="/api/projects/${encodeURIComponent(prefix)}/output"
               title="${done ? '' : esc(t('mon.downloadDisabled'))}">${esc(t('book.downloadTxt'))}</a>
        </div>
        <div class="hint" style="margin-top:10px">${esc(t('book.chaptersHint'))}</div>
        <div class="card" id="b-structure" style="margin-top:14px">
            <div class="title">${esc(t('book.structure'))}</div>
            <div class="cfg-hint">${esc(t('book.structureHint'))}</div>
            <div id="b-structure-body"><div class="cfg-hint">${esc(t('common.loading'))}</div></div>
            <div id="b-structure-call"></div>
        </div>
    `;

    // The headings the FB2 is cut by: marked by the large model on request, and
    // shown as the outline they give, so a wrong mark is seen before the book
    // reaches a reader rather than in it.
    const structureBody = document.getElementById('b-structure-body');
    // Unsaved corrections to the outline, or null when it is only being shown.
    let editing = null;
    guardLeaving(() => !!editing?.dirty, t('book.structureLeave'));

    // A marking call runs on the server for minutes. While it does, the card
    // says so with a running clock, and asks the server every few seconds what
    // it is doing — which is also how a page left and come back to finds it.
    // `posting` is this page's own press: its answer draws the result and says
    // done, so the poll only redraws for a call started from an earlier visit.
    let tick = null, poll = null, posting = false;
    const stopStructureTimers = () => { clearInterval(tick); clearInterval(poll); tick = poll = null; };
    setCleanup(stopStructureTimers);
    const clock = ms => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
    const runningLine = (run) => {
        const viaKey = { agy: 'cfg.provider.agy', claude: 'cfg.provider.claude', google: 'cfg.group.google_model', local: 'cfg.group.logic_model',
            groq: 'cfg.group.groq_model', openai: 'cfg.provider.openai' }[run.provider];
        const parts = [run.model, viaKey ? t('book.structureVia', { via: t(viaKey) }) : ''].filter(Boolean);
        const who = parts.length ? ' — ' + parts.join(' ') : '';
        const now = Date.now();
        let text = t('book.structureRunningLine', { who, elapsed: clock(now - Date.parse(run.startedAt)) });
        if (run.retryAt) {
            text += ' · ' + t('book.structureRetry', { reason: run.retryReason || '', wait: Math.max(0, Math.ceil((Date.parse(run.retryAt) - now) / 1000)), n: run.attempt + 1, of: run.attempts });
        } else if (run.attempt > 1) {
            text += ' · ' + t('book.structureAttempt', { n: run.attempt, of: run.attempts });
        }
        return text;
    };
    const watchStructure = (rep) => {
        stopStructureTimers();
        if (!rep.running) return;
        let run = rep.running;
        const line = () => document.getElementById('b-structure-running');
        tick = setInterval(() => { const el = line(); if (el) el.textContent = runningLine(run); }, 1000);
        poll = setInterval(async () => {
            let next;
            try { next = await api(`/api/projects/${encodeURIComponent(prefix)}/structure`); } catch { return; }
            if (next.running) { run = next.running; return; }
            stopStructureTimers();
            if (posting || editing) return;
            drawStructure(next);
            const failedNow = next.failure && Date.parse(next.failure.at) >= Date.parse(run.startedAt);
            toast(t(failedNow ? 'book.structureFailed' : 'book.structureDone'), failedNow ? 'error' : 'ok');
        }, 3000);
    };

    const drawStructure = (rep) => {
        editing = null;
        const status = !rep.candidates ? t('book.structureEmpty')
            : !rep.marked ? t('book.structureNone')
            : rep.model ? t('book.structureStatus', { n: rep.outline.length, model: rep.model, date: fmtDate(rep.generatedAt) })
            : t('book.structureStatusHand', { n: rep.outline.length });
        const edited = rep.editedAt
            ? `<div class="cfg-hint">${esc(t('book.structureEdited', { n: rep.hand, date: fmtDate(rep.editedAt) }))}</div>` : '';
        const stale = rep.marked && (rep.unmarked || rep.lost)
            ? `<div class="cfg-hint">⚠ ${esc(t('book.structureStale', { unmarked: rep.unmarked, lost: rep.lost }))}</div>` : '';
        const rows = rep.outline.map(r => `<div class="outline-row" style="padding-left:${(r.level - 1) * 20}px">`
            + `${esc(r.title.join(' '))} <span class="cfg-hint">#${r.chunk + 1}</span>`
            + `${r.hand ? ` <span class="cfg-hint" title="${esc(t('book.structureHandHint'))}">✎</span>` : ''}</div>`).join('');
        // A failure stays in the card until the next run — unless the outline
        // has been made since, by hand or by a pasted answer.
        const madeAt = Math.max(Date.parse(rep.generatedAt || 0) || 0, Date.parse(rep.editedAt || 0) || 0);
        const failed = !rep.running && rep.failure && Date.parse(rep.failure.at) > madeAt
            ? `<div class="busy-line failed">${esc(t('book.structureFailedAt', { date: fmtDate(rep.failure.at), error: rep.failure.error }))}</div>` : '';
        const running = rep.running
            ? `<div class="busy-line" id="b-structure-running">${esc(runningLine(rep.running))}</div>` : '';
        structureBody.innerHTML = `
            <div class="cfg-hint" style="margin:8px 0">${esc(status)}</div>${edited}${stale}${running}${failed}
            ${rep.candidates ? `<div class="row" style="margin:8px 0">
                <button id="b-structure-edit" ${rep.running ? 'disabled' : ''}>${esc(t('book.structureEdit'))}</button>
                <span class="cfg-hint">${esc(t('book.structureCost', { n: rep.candidates, tokens: fmtNum(rep.tokens) }))}</span>
            </div>` : ''}
            ${rep.hand && rep.marked ? `<div class="cfg-hint">${esc(t('book.structureRerunKeeps'))}</div>` : ''}
            ${rows ? `<div class="outline" style="max-height:360px;overflow:auto">${rows}</div>` : ''}`;
        document.getElementById('b-structure-edit')?.addEventListener('click', () => editStructure(rep));
        watchStructure(rep);
        current = rep;
        panel?.draw();
    };

    /**
     * Ask the model for the marks, the way the book's tabs say (`route`). The
     * call answers only when it is over; what it is doing meanwhile is asked
     * separately, a moment after it has been registered.
     */
    let current = null;
    let panel = null;
    const runStructure = async (route) => {
        posting = true;
        current = { ...current, running: { startedAt: new Date().toISOString() } };
        panel?.draw();
        const call = api(`/api/projects/${encodeURIComponent(prefix)}/structure`, { method: 'POST', body: route ? { route } : {} });
        setTimeout(() => {
            if (!posting) return;
            api(`/api/projects/${encodeURIComponent(prefix)}/structure`)
                .then(r => { if (posting && r.running) drawStructure(r); })
                .catch(() => {});
        }, 400);
        try {
            const done = await call;
            posting = false;
            drawStructure(done);
            toast(t('book.structureDone'), 'ok');
        } catch (err) {
            posting = false;
            // The card keeps the failure; redraw from the server's record.
            try { drawStructure(await api(`/api/projects/${encodeURIComponent(prefix)}/structure`)); } catch { /* the error says it */ }
            throw err;
        }
    };
    // Correcting the outline. The marks are held flat, one per line, in book
    // order; a title of two lines is the second marked joinPrev. Everything is
    // drawn from that list, and saving sends it back whole.
    const editStructure = async (rep) => {
        let lines;
        try { lines = (await api(`/api/projects/${encodeURIComponent(prefix)}/structure/candidates`)).lines; }
        catch (e) { toast(e.message, 'error'); return; }
        const byKey = new Map(lines.map(l => [l.key, l]));
        editing = {
            dirty: false, gap: null, found: null, query: '',
            marks: rep.outline.flatMap(r => r.parts.map((p, i) => ({
                key: p.key, text: p.text, pos: p.pos, chunk: byKey.get(p.key)?.chunk ?? r.chunk,
                level: r.level, joinPrev: i > 0,
            }))),
        };
        const groups = () => {
            const out = [];
            for (const m of editing.marks) {
                const last = out[out.length - 1];
                if (m.joinPrev && last && last[last.length - 1].pos === m.pos - 1) last.push(m);
                else out.push([m]);
            }
            return out;
        };
        const changed = () => { editing.dirty = true; draw(); };
        const add = (line, level) => {
            if (editing.marks.some(m => m.key === line.key)) return;
            editing.marks.push({ key: line.key, text: line.text, pos: line.pos, chunk: line.chunk, level, joinPrev: false });
            editing.marks.sort((a, b) => a.pos - b.pos);
            // Shown where it landed: a line found by search goes somewhere far
            // down the outline, out of sight of the button that put it there.
            editing.flash = line.key;
            changed();
        };
        const levelButtons = (key) => [1, 2, 3].map(n =>
            `<button class="btn-sm" data-add="${esc(key)}" data-level="${n}">+ ${esc(t('book.level.' + n))}</button>`).join(' ');
        const lineRow = (l) => `<div class="st-line" title="${esc(`${l.before}\n▶ ${l.text}\n${l.after}`)}">
                <a class="cfg-hint" href="#/chunk/${encodeURIComponent(prefix)}/${l.chunk}">#${l.chunk + 1}</a>
                <span class="st-text">${esc(l.text)}</span>
                ${editing.marks.some(m => m.key === l.key)
                    ? `<span class="cfg-hint">${esc(t('book.structureAlready'))}</span>` : levelButtons(l.key)}
            </div>`;
        const gapRow = (lo, hi) => {
            const open = editing.gap === lo;
            const inside = open ? lines.filter(l => l.pos > lo && l.pos < hi && !editing.marks.some(m => m.key === l.key)) : [];
            return `<div class="st-gap">
                <button class="btn-sm" data-gap="${lo}">${open ? '−' : '+'}</button>
                ${open ? `<div class="st-gap-list">${inside.length ? inside.map(lineRow).join('')
                    : `<div class="cfg-hint">${esc(t('book.structureGapEmpty'))}</div>`}</div>` : ''}
            </div>`;
        };
        const draw = () => {
            const gs = groups();
            let html = '';
            gs.forEach((g, gi) => {
                const prevLast = gi > 0 ? gs[gi - 1][gs[gi - 1].length - 1].pos : -1;
                html += gapRow(prevLast, g[0].pos);
                const adjacent = gi > 0 && g[0].pos === prevLast + 1;
                html += `<div class="st-row${g.some(m => m.key === editing.flash) ? ' st-flash' : ''}" style="margin-left:${(g[0].level - 1) * 20}px">
                    <select data-level-of="${gi}">${[1, 2, 3].map(n =>
                        `<option value="${n}" ${g[0].level === n ? 'selected' : ''}>${esc(t('book.level.' + n))}</option>`).join('')}</select>
                    <span class="st-title">${g.map((m, i) => `${i ? `<button class="btn-sm" data-split="${esc(m.key)}" title="${esc(t('book.structureSplit'))}">✂</button> ` : ''}${esc(m.text)}`).join(' ')}</span>
                    <a class="cfg-hint" href="#/chunk/${encodeURIComponent(prefix)}/${g[0].chunk}">#${g[0].chunk + 1}</a>
                    <span class="spacer"></span>
                    ${adjacent ? `<button class="btn-sm" data-join="${gi}">${esc(t('book.structureJoin'))}</button>` : ''}
                    <button class="btn-sm" data-remove="${gi}">${esc(t('book.structureRemove'))}</button>
                </div>`;
            });
            html += gapRow(gs.length ? gs[gs.length - 1][gs[gs.length - 1].length - 1].pos : -1, Infinity);
            structureBody.innerHTML = `
                <div class="row" style="margin:8px 0">
                    <button id="st-save" class="primary" ${editing.dirty ? '' : 'disabled'}>${esc(t('common.save'))}</button>
                    <button id="st-cancel">${esc(t('book.structureCancel'))}</button>
                </div>
                <div class="cfg-hint">${esc(t('book.structureEditHint'))}</div>
                <div class="st-search">
                    <div class="row">
                        <input id="st-query" type="search" placeholder="${esc(t('book.structureFind'))}" value="${esc(editing.query)}">
                        <button id="st-find">${esc(t('book.structureFindBtn'))}</button>
                        ${editing.found ? `<button id="st-found-close" class="btn-sm" title="${esc(t('book.structureFindClose'))}">✕</button>` : ''}
                    </div>
                    ${editing.found ? `<div class="cfg-hint" style="margin-top:6px">${esc(editing.found.length
                        ? t('book.structureFound', { q: editing.foundFor, n: editing.found.length })
                        : t('book.structureFindNone', { q: editing.foundFor }))}</div>
                        ${editing.found.length ? `<div class="st-found">${editing.found.map(lineRow).join('')}</div>` : ''}` : ''}
                </div>
                <div class="st-outline-title">${esc(t('book.structureOutline'))}</div>
                <div class="outline st-edit">${html}</div>`;
            wire(gs);
            if (editing.focusQuery) {
                const q = document.getElementById('st-query');
                q.focus();
                q.setSelectionRange(q.value.length, q.value.length);
                editing.focusQuery = false;
            }
            if (editing.flash) {
                structureBody.querySelector('.st-flash')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
                editing.flash = null;
            }
        };
        const wire = (gs) => {
            const find = async () => {
                editing.query = document.getElementById('st-query').value;
                const q = editing.query.trim();
                if (q.length < 2) { toast(t('book.structureFindShort'), 'error'); return; }
                try {
                    editing.found = (await api(`/api/projects/${encodeURIComponent(prefix)}/structure/find?q=${encodeURIComponent(q)}`)).lines;
                } catch (e) { toast(e.message, 'error'); return; }
                editing.foundFor = q;
                editing.focusQuery = true;
                draw();
            };
            document.getElementById('st-found-close')?.addEventListener('click', () => {
                editing.found = null;
                draw();
            });
            document.getElementById('st-find').addEventListener('click', find);
            document.getElementById('st-query').addEventListener('keydown', (e) => { if (e.key === 'Enter') find(); });
            document.getElementById('st-cancel').addEventListener('click', async () => {
                if (editing.dirty && !await ask({ text: t('book.structureLeave'), confirm: t('dlg.leave'), danger: true })) return;
                drawStructure(rep);
            });
            document.getElementById('st-save').addEventListener('click', async (e) => {
                e.currentTarget.disabled = true;
                try {
                    const next = await api(`/api/projects/${encodeURIComponent(prefix)}/structure`, {
                        method: 'PUT',
                        body: { headings: editing.marks.map(m => ({ key: m.key, level: m.level, joinPrev: m.joinPrev })) },
                    });
                    drawStructure(next);
                    toast(t('book.structureSaved'), 'ok');
                } catch (err) { toast(err.message, 'error'); e.currentTarget.disabled = false; }
            });
            structureBody.querySelectorAll('[data-level-of]').forEach(sel => sel.addEventListener('change', () => {
                for (const m of gs[+sel.dataset.levelOf]) m.level = +sel.value;
                changed();
            }));
            structureBody.querySelectorAll('[data-remove]').forEach(b => b.addEventListener('click', () => {
                const gone = new Set(gs[+b.dataset.remove].map(m => m.key));
                editing.marks = editing.marks.filter(m => !gone.has(m.key));
                changed();
            }));
            structureBody.querySelectorAll('[data-join]').forEach(b => b.addEventListener('click', () => {
                const g = gs[+b.dataset.join];
                const level = gs[+b.dataset.join - 1][0].level;
                for (const m of g) m.level = level;
                g[0].joinPrev = true;
                changed();
            }));
            structureBody.querySelectorAll('[data-split]').forEach(b => b.addEventListener('click', () => {
                const m = editing.marks.find(x => x.key === b.dataset.split);
                if (m) m.joinPrev = false;
                changed();
            }));
            structureBody.querySelectorAll('[data-gap]').forEach(b => b.addEventListener('click', () => {
                const lo = Number(b.dataset.gap);
                editing.gap = editing.gap === lo ? null : lo;
                draw();
            }));
            structureBody.querySelectorAll('[data-add]').forEach(b => b.addEventListener('click', () => {
                const line = byKey.get(b.dataset.add) || editing.found?.find(l => l.key === b.dataset.add);
                if (line) add(line, +b.dataset.level);
            }));
        };
        draw();
    };

    const loadStructure = () => api(`/api/projects/${encodeURIComponent(prefix)}/structure`)
        .then(drawStructure)
        .catch(e => { structureBody.innerHTML = `<div class="cfg-hint">${esc(t('common.error', { msg: e.message }))}</div>`; });
    loadStructure();
    // Sent the way the book's tabs say, or by hand, for when the model is busy
    // or the API is out of reach: the same prompt to a web console, the answer
    // back through the same checks.
    panel = await createBookCallPanel(prefix, 'structure', {
        el: document.getElementById('b-structure-call'),
        title: t('bc.heading', { stage: t('book.structure') }),
        get runLabel() { return t(current?.running ? 'book.structureRunning' : current?.marked ? 'book.structureRerun' : 'book.structureRun'); },
        ready: () => (!current ? { ok: false, why: '' } : current.running ? { ok: false, why: '' }
            : !current.candidates ? { ok: false, why: t('book.structureEmpty') } : { ok: true }),
        run: runStructure,
        onDone: loadStructure,
    });

    document.getElementById('b-save').addEventListener('click', async () => {
        try {
            await api(`/api/projects/${encodeURIComponent(prefix)}/book-meta`, {
                method: 'PUT',
                body: {
                    title: document.getElementById('b-title').value,
                    author: document.getElementById('b-author').value,
                    annotation: document.getElementById('b-annotation').value,
                },
            });
            toast(t('book.saved'), 'ok');
        } catch (e) {
            toast(e.message, 'error');
        }
    });

    const coverInput = document.getElementById('b-cover-input');
    const coverBox = document.getElementById('b-cover-box');
    const coverDeleteBtn = document.getElementById('b-cover-delete');

    function showCover(hasCover) {
        coverBox.innerHTML = hasCover
            ? `<img id="b-cover-img" src="${esc(coverUrl())}" alt="">`
            : `<span class="cover-none">${esc(t('book.coverNone'))}</span>`;
        coverDeleteBtn.hidden = !hasCover;
    }

    document.getElementById('b-cover-upload').addEventListener('click', () => coverInput.click());
    coverInput.addEventListener('change', async () => {
        const file = coverInput.files[0];
        if (!file) return;
        try {
            // Raw body, same pattern as the book upload — no multipart parser.
            const r = await fetch(`/api/projects/${encodeURIComponent(prefix)}/cover`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/octet-stream' },
                body: file,
            });
            const data = await r.json().catch(() => ({}));
            if (!r.ok) {
                throw new Error(data.code === 'bad_image' ? t('book.err.badImage') : (data.error || `HTTP ${r.status}`));
            }
            showCover(true);
            toast(t('book.coverSaved'), 'ok');
        } catch (e) {
            toast(e.message, 'error');
        } finally {
            coverInput.value = '';
        }
    });

    coverDeleteBtn.addEventListener('click', async () => {
        try {
            await api(`/api/projects/${encodeURIComponent(prefix)}/cover`, { method: 'DELETE' });
            showCover(false);
            toast(t('book.coverDeleted'), 'ok');
        } catch (e) {
            toast(e.message, 'error');
        }
    });
}
