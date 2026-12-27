/* The passport view. */

import { app, esc, api, toast, fmtDate, fmtNum, setCrumbs, crumbBook, crumbHome, setBookTabs, refreshTabCounts, setHelp } from '../ui/core.js';
import { setCleanup, guardLeaving } from '../ui/router.js';
import { createBookCallPanel } from '../ui/bookcall.js';
import { showError, clearError } from '../ui/notice.js';
import { t } from '../i18n.js';

/**
 * The book passport: decisions that hold for the whole book, and the map of
 * which chunk belongs to which narrator.
 *
 * Editable because it is a human artifact like the glossary — the model
 * proposes, the translator decides. The point-of-view map is shown as a strip
 * rather than a table: what a person needs to see is whether the alternation
 * looks right, and where the gaps are, not thirty-nine rows of indices.
 */
/**
 * What the finished translation actually does about dialogue, next to the norm
 * the passport sets. Silent until something is translated: before that there is
 * no observation to make, and an empty line under the field would read as one.
 */
function speechNote(speech) {
    if (!speech || !speech.counts) return '';
    const counts = Object.entries(speech.counts).map(([m, n]) => `${m} ${n}`).join(',  ');
    const parts = [t('pass.dialogueCounts', { counts })];
    if (!speech.expected) {
        parts.push(t('pass.dialogueNoNorm'));
    } else if (speech.deviations.length) {
        parts.push(t('pass.dialogueOff', {
            pct: Math.round(100 * speech.share),
            n: speech.deviations.length,
        }));
    } else {
        parts.push(t('pass.dialogueHeld'));
    }
    return '<br>' + parts.map(esc).join('<br>');
}

/**
 * A whole-book call of this page — the passport, the narrator map — sent the
 * way the book's tabs say, or carried by hand. It runs as the monitor's
 * stages do; what it does is seen there.
 */
function callPanelOf(prefix, kind) {
    return createBookCallPanel(prefix, kind, {
        el: document.getElementById(`p-call-${kind}`),
        title: t('bc.heading', { stage: t(kind === 'povmap' ? 'ph.povmap' : 'ph.passport') }),
        purpose: t('bc.purpose.' + kind),
        run: async (route) => {
            const res = await api('/api/run', { method: 'POST', body: { prefix, stage: kind, ...(route ? { route } : {}) } });
            if (res?.tooLarge) {
                throw new Error(t('mon.tooLargeForApi', { stage: t(kind === 'povmap' ? 'ph.povmap' : 'ph.passport'), tokens: fmtNum(res.tokens), budget: fmtNum(res.budget) }));
            }
            toast(t('bc.started'), 'ok');
        },
        onDone: () => renderPassport(prefix),
    });
}

export async function renderPassport(prefix, params = new URLSearchParams()) {
    const callPanel = (kind) => callPanelOf(prefix, kind);
    setCrumbs(`${crumbHome()} / ${crumbBook(prefix)}`);
    setBookTabs(prefix, 'passport');
    setHelp('passport');
    app.innerHTML = `<div class="loading">${esc(t('common.loading'))}</div>`;

    let data;
    try { data = await api(`/api/projects/${encodeURIComponent(prefix)}/passport`); }
    catch (e) { app.innerHTML = `<div class="loading">${esc(t('common.error', { msg: e.message }))}</div>`; return; }

    // No passport yet is exactly when a person wants to build one, and this page
    // used to answer that by sending them to the monitor. The card that builds it
    // is on this page; it is the only thing that belongs on it while there is
    // nothing to edit.
    if (!data.exists) {
        app.innerHTML = `<h2>${esc(t('pass.heading'))}: ${esc(prefix)}</h2>
            <div class="empty-note">${esc(t('pass.missing'))}</div>
            <div id="p-call-passport"></div>`;
        await callPanel('passport');
        return;
    }

    const p = data.passport;
    const total = data.totalChunks || 0;
    let dirty = false;

    const sel = (name, value, options) => `<select data-p="${name}">`
        + options.map(([v, label]) => `<option value="${v}" ${String(value ?? '') === v ? 'selected' : ''}>${esc(label)}</option>`).join('')
        + `</select>`;

    const povColor = (name) => {
        // Stable colour per character so the strip reads as a pattern.
        const cast = (p.characters || []).map(c => c.name);
        const i = cast.indexOf(name);
        return i < 0 ? 'var(--border)' : `hsl(${(i * 97) % 360} 55% 45%)`;
    };

    const strip = total && (p.povMap || []).length
        ? `<div class="pov-strip">` + (p.povMap || []).map(s => {
            const w = ((s.toChunk - s.fromChunk + 1) / total) * 100;
            const title = t('pass.spanTitle', { from: s.fromChunk + 1, to: s.toChunk + 1, who: s.character || t('pass.unknown'), src: s.source || '—' });
            return `<span class="pov-span" style="width:${w}%;background:${s.character ? povColor(s.character) : 'var(--panel2)'}" title="${esc(title)}">${esc(s.character || '?')}</span>`;
        }).join('') + `</div>`
        : `<div class="cfg-hint">${esc(t(data.povMapNeeded ? 'pass.noMapYet' : 'pass.noMap'))}</div>`;

    app.innerHTML = `
        <div class="toolbar">
            <h2 style="margin:0">${esc(t('pass.heading'))}: ${esc(prefix)}</h2>
            <span class="spacer"></span>
            <span id="p-dirty" class="dirty" hidden>${esc(t('gloss.unsaved'))}</span>
            <button id="p-save" class="primary">${esc(t('common.save'))}</button>
        </div>

        <div class="card">
            <div class="title">${esc(t('pass.narration'))}</div>
            <div class="cfg-field"><label>${esc(t('pass.kind'))}</label><div class="cfg-input">
                ${sel('kind', p.kind, [['fiction', t('pass.kindFiction')], ['nonfiction', t('pass.kindNonfiction')]])}
                <span class="cfg-hint">${esc(t('pass.kindHint'))}</span></div></div>
            <div class="cfg-field"><label>${esc(t('pass.person'))}</label><div class="cfg-input">
                ${sel('narration.person', p.narration?.person, [['', '—'], ['first', t('mon.person.first')], ['second', t('mon.person.second')], ['third', t('mon.person.third')]])}
                ${sel('narration.tense', p.narration?.tense, [['', '—'], ['present', t('pass.tensePresent')], ['past', t('pass.tensePast')]])}</div></div>
            <div class="cfg-field"><label>${esc(t('pass.address'))}</label><div class="cfg-input">
                <input type="text" data-p="narration.addressForm" value="${esc(p.narration?.addressForm || '')}" style="max-width:120px">
                <span class="cfg-hint">${esc(t('pass.addressHint'))}</span></div></div>
            ${p.kind === 'nonfiction' ? `<div class="cfg-field"><label>${esc(t('pass.readerGender'))}</label><div class="cfg-input">
                ${sel('readerGender', p.readerGender || 'm', [['m', t('gloss.genderM')], ['f', t('gloss.genderF')], ['neutral', t('pass.readerNeutral')]])}
                <span class="cfg-hint">${esc(t('pass.readerHint'))}</span></div></div>` : ''}
            <div class="cfg-field"><label>${esc(t('pass.register'))}</label><div class="cfg-input">
                <input type="text" data-p="register" value="${esc(p.register || '')}"></div></div>
            <div class="cfg-field"><label>${esc(t('pass.author'))}</label><div class="cfg-input">
                <input type="text" data-p="author.name" value="${esc(p.author?.name || '')}" placeholder="${esc(t('pass.authorPlaceholder'))}" style="max-width:220px">
                ${sel('author.gender', p.author?.gender || '', [['', '—'], ['m', t('gloss.genderM')], ['f', t('gloss.genderF')], ['n', t('gloss.genderN')]])}
                <span class="cfg-hint">${esc(t('pass.authorHint'))}
                ${p.author?.inText === true ? '<br>' + esc(t('pass.authorInText')) : ''}
                ${p.author?.inText === false ? '<br>' + esc(t('pass.authorRecognised')) : ''}
                ${p.author?.note ? '<br>' + esc(t('pass.note')) + ': ' + esc(p.author.note) : ''}</span></div></div>
            <div class="cfg-field"><label>${esc(t('pass.dialogue'))}</label><div class="cfg-input">
                <input type="text" data-p="dialogue.marker" value="${esc(p.dialogue?.marker || '')}" style="max-width:70px">
                <span class="cfg-hint">${esc(t('pass.dialogueHint'))}
                ${p.dialogue?.source ? '<br>' + esc(t('pass.dialogueFrom.' + p.dialogue.source)) : ''}
                ${p.dialogue?.sample ? '<br>' + esc(t('pass.dialogueSample', { sample: p.dialogue.sample })) : ''}
                ${speechNote(data.speech)}</span></div></div>
            ${p.narration?.addressNote ? `<div class="cfg-hint" style="margin-top:8px">${esc(t('pass.note'))}: ${esc(p.narration.addressNote)}</div>` : ''}
        </div>

        <h3>${esc(t('pass.notes'))}</h3>
        <div class="cfg-hint">${esc(t('pass.notesHint'))}</div>
        <table class="glossary">
            <thead><tr>
                <th style="width:20%">${esc(t('pass.noteTopic'))}</th>
                <th>${esc(t('pass.noteAdvice'))}</th>
                <th style="width:18%"></th>
            </tr></thead>
            <tbody id="p-notes"></tbody>
        </table>
        <div class="toolbar" style="margin-top:6px">
            <button id="p-note-add" class="btn">${esc(t('pass.noteAdd'))}</button>
            <button id="p-note-bring" class="btn" title="${esc(t('pass.bringTitle'))}">${esc(t('pass.bring'))}</button>
            <span class="cfg-hint" id="p-notes-cost"></span>
        </div>
        <div id="p-bring-panel" class="card" hidden></div>
        <div id="p-notes-block" class="rv-block" hidden>${esc(t('pass.decideDirty'))}</div>
        <div id="p-notes-error" hidden></div>

        <h3>${esc(t('pass.cast'))}</h3>
        <table class="glossary">
            <thead><tr>
                <th style="width:20%">${esc(t('pass.name'))}</th>
                <th style="width:8%">${esc(t('gloss.colGender'))}</th>
                <th>${esc(t('pass.dossier'))}</th>
            </tr></thead>
            <tbody id="p-cast">${(p.characters || []).map((c, i) => `<tr data-ci="${i}">
                <td><input data-cf="name" value="${esc(c.name)}"></td>
                <td><select data-cf="gender">
                    <option value="" ${!c.gender ? 'selected' : ''}>—</option>
                    <option value="m" ${c.gender === 'm' ? 'selected' : ''}>${esc(t('gloss.genderM'))}</option>
                    <option value="f" ${c.gender === 'f' ? 'selected' : ''}>${esc(t('gloss.genderF'))}</option>
                </select></td>
                <td><div class="grow" data-val="${esc(c.dossier || '')}"><textarea data-cf="dossier" rows="1">${esc(c.dossier || '')}</textarea></div></td>
            </tr>`).join('')}</tbody>
        </table>

        <h3>${esc(t('pass.map'))}</h3>
        ${strip}
        ${(p.povMap || []).length ? `<div class="cfg-hint">${esc(t('pass.mapHint', { n: (p.povMap || []).length, total }))}</div>` : ''}
        ${data.povMapNeeded ? `${data.translated ? `<div class="cfg-hint">${esc(t('pass.povMapTranslated', { n: data.translated }))}</div>` : ''}
            <div id="p-call-povmap"></div>` : ''}
        ${p.source?.model ? `<div class="cfg-hint" style="margin-top:12px">${esc(t('pass.source', { model: p.source.model, date: fmtDate(p.source.generatedAt) }))}${p.source.povMapFrom ? ` · ${esc(t('pass.mapFrom.' + p.source.povMapFrom))}` : ''}</div>` : ''}
        <div id="p-call-passport"></div>
    `;

    if (data.povMapNeeded) await callPanel('povmap');
    await callPanel('passport');

    const dirtyEl = document.getElementById('p-dirty');
    const markDirty = () => { dirty = true; dirtyEl.hidden = false; syncNoteDecisions(); };
    // A decision on a note is written at once, on its own. With unsaved edits on
    // the page it waits: the note it is about may be one of the edits.
    const syncNoteDecisions = () => {
        document.querySelectorAll('#p-notes [data-note-decide]').forEach(b => {
            b.disabled = dirty;
            b.title = dirty ? t('pass.decideDirty') : '';
        });
        document.getElementById('p-notes-block').hidden = !dirty || !p.notes.some(n => (n.status || 'proposed') === 'proposed');
    };

    // Notes for the translator: the model proposes, a person decides, and only
    // accepted ones reach a prompt — so the decision is the whole interface.
    p.notes = Array.isArray(p.notes) ? p.notes : [];
    const notesBody = document.getElementById('p-notes');
    const notesCost = document.getElementById('p-notes-cost');
    let notesChanged = false;
    // Where a note starts and stops holding. A place is a quote from the
    // original, found here by what a person remembers of it — see
    // src_v4/core/note_bounds.js. `bounds` says where each quote falls.
    const bounds = data.bounds || {};
    let picking = null;   // {i, side, query, hits}
    const boundChip = (n, i, side) => {
        const quote = n[side];
        if (!quote) return `<button class="btn-sm" data-nb-set="${side}" data-ni="${i}">${esc(t('pass.noteSet.' + side))}</button>`;
        const at = bounds[quote];
        const where = at?.found ? t('pass.noteAt.' + side, { n: at.chunk + 1 }) : t('pass.noteAtUnknown.' + side);
        const short = quote.length > 70 ? quote.slice(0, 70) + '…' : quote;
        const lost = at && !at.found ? `<div class="warn-text">${esc(t(at.ambiguous ? 'pass.noteBoundTwice' : 'pass.noteBoundLost'))}</div>` : '';
        return `<span class="note-bound" title="${esc(quote)}">${esc(where)} «${esc(short)}»
            <button class="btn-sm" data-nb-clear="${side}" data-ni="${i}" title="${esc(t('pass.noteBoundClear'))}">✕</button></span>${lost}`;
    };
    const boundsRow = (n, i) => {
        const from = bounds[n.from], until = bounds[n.until];
        const backwards = from?.found && until?.found && from.chunk > until.chunk;
        return `<div class="note-bounds">${!n.from && !n.until ? `<span class="cfg-hint">${esc(t('pass.noteWholeBook'))}</span>` : ''}
            ${boundChip(n, i, 'from')} ${boundChip(n, i, 'until')}
            ${backwards ? `<div class="warn-text">${esc(t('pass.noteBackwards'))}</div>` : ''}</div>`;
    };
    const pickRow = () => {
        const hits = picking.hits;
        const hit = (h, k) => `<div class="st-line">
            <a class="cfg-hint" href="#/chunk/${encodeURIComponent(prefix)}/${h.chunk}">#${h.chunk + 1}</a>
            <span class="cfg-hint">${esc(t('pass.noteSide.' + h.side))}</span>
            <span class="st-text">${esc(h.text)}${h.approx ? `<div class="cfg-hint">${esc(t('pass.noteApprox', { quote: h.quote }))}</div>` : ''}</span>
            <button class="btn-sm" data-nb-pick="${k}">${esc(t('pass.notePick'))}</button></div>`;
        return `<tr class="nb-find"><td colspan="3"><div class="st-search">
            <div class="cfg-hint" style="margin-bottom:6px">${esc(t('pass.noteFindHint.' + picking.side))}</div>
            <div class="row">
                <input id="nb-query" type="search" placeholder="${esc(t('book.structureFind'))}" value="${esc(picking.query)}">
                <button id="nb-find">${esc(t('book.structureFindBtn'))}</button>
                <button id="nb-close" class="btn-sm" title="${esc(t('book.structureFindClose'))}">✕</button>
            </div>
            ${hits ? (hits.length ? `<div class="st-found">${hits.map(hit).join('')}</div>`
                : `<div class="cfg-hint" style="margin-top:6px">${esc(t('book.structureFindNone', { q: picking.query }))}</div>`) : ''}
        </div></td></tr>`;
    };
    // The note a link from the monitor came for.
    const focusNote = params.get('note');
    const renderNotes = () => {
        notesBody.innerHTML = p.notes.length ? p.notes.map((n, i) => {
            const status = n.status || 'proposed';
            const decide = (to, label, cls) => `<button class="${cls}" data-note-decide="${to}" data-ni="${i}">${esc(t(label))}</button>`;
            const actions = [
                status === 'proposed' ? decide('accepted', 'rev.accept', 'primary') : '',
                status !== 'rejected' ? decide('rejected', 'rev.dismiss', '') : decide('proposed', 'rev.restore', ''),
                n.source !== 'model' ? `<button class="danger" data-note="delete" data-ni="${i}" title="${esc(t('pass.noteDelete'))}">✕</button>` : '',
            ].join(' ');
            return `<tr data-ni="${i}" class="note-${status}${String(i) === focusNote ? ' rv-focus' : ''}"${status === 'rejected' ? ' style="opacity:.5"' : ''}>
                <td><input data-nf="topic" value="${esc(n.topic || '')}"></td>
                <td><div class="grow" data-val="${esc(n.advice || '')}"><textarea data-nf="advice" rows="1">${esc(n.advice || '')}</textarea></div>${boundsRow(n, i)}</td>
                <td><div class="cfg-hint">${esc(t('pass.noteStatus.' + status))}${n.source === 'hand' ? ' · ' + esc(t('pass.noteHand')) : n.source === 'review' ? ' · ' + esc(t('pass.noteReview')) : n.source === 'series' ? ' · ' + esc(t('pass.noteSeries', { book: n.book || '—' })) : ''}</div>${actions}</td>
            </tr>${picking?.i === i ? pickRow() : ''}`;
        }).join('') : `<tr><td colspan="3" class="cfg-hint">${esc(t('pass.notesNone'))}</td></tr>`;
        if (picking) {
            const q = document.getElementById('nb-query');
            if (q && picking.focus) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); picking.focus = false; }
        }
        const accepted = p.notes.filter(n => n.status === 'accepted').length;
        // The count comes from the server's tokenizer and describes the saved
        // passport; after a change it is stale until the next save.
        notesCost.textContent = accepted
            ? (notesChanged ? t('pass.notesCostStale', { n: accepted }) : t('pass.notesCost', { n: accepted, tokens: data.notesTokens || 0 }))
            : '';
        syncNoteDecisions();
    };
    renderNotes();
    notesBody.querySelector('.rv-focus')?.scrollIntoView({ block: 'center' });

    const findPlace = async () => {
        picking.query = document.getElementById('nb-query').value;
        const q = picking.query.trim();
        if (q.length < 3) { toast(t('pass.noteFindShort'), 'error'); return; }
        try {
            picking.hits = (await api(`/api/projects/${encodeURIComponent(prefix)}/passport/find?q=${encodeURIComponent(q)}`)).hits;
        } catch (err) { toast(err.message, 'error'); return; }
        picking.focus = true;
        renderNotes();
    };
    notesBody.addEventListener('keydown', (e) => {
        if (e.target.id === 'nb-query' && e.key === 'Enter') findPlace();
        if (e.target.id === 'nb-query' && e.key === 'Escape') { picking = null; renderNotes(); }
    });
    notesBody.addEventListener('click', (e) => {
        if (e.target.closest('#nb-find')) { findPlace(); return; }
        if (e.target.closest('#nb-close')) { picking = null; renderNotes(); return; }
        const set = e.target.closest('button[data-nb-set]');
        if (set) {
            picking = { i: +set.dataset.ni, side: set.dataset.nbSet, query: picking?.query || '', hits: picking?.hits || null, focus: true };
            renderNotes();
            return;
        }
        const pick = e.target.closest('button[data-nb-pick]');
        if (pick) {
            const h = picking.hits[+pick.dataset.nbPick];
            p.notes[picking.i][picking.side] = h.quote;
            bounds[h.quote] = { found: true, chunk: h.chunk, cut: h.cut };
            picking = null;
            notesChanged = true;
            renderNotes();
            markDirty();
            return;
        }
        const clear = e.target.closest('button[data-nb-clear]');
        if (clear) {
            delete p.notes[+clear.dataset.ni][clear.dataset.nbClear];
            notesChanged = true;
            renderNotes();
            markDirty();
            return;
        }
        const decision = e.target.closest('[data-note-decide]');
        if (decision) { decideNote(+decision.dataset.ni, decision.dataset.noteDecide); return; }
        const btn = e.target.closest('button[data-note]');
        if (!btn) return;
        p.notes.splice(+btn.dataset.ni, 1);
        // Rows below a deleted one move up; a search left open would follow
        // the wrong note.
        picking = null;
        notesChanged = true;
        renderNotes();
        markDirty();
    });
    async function decideNote(i, status) {
        if (dirty) return;
        const slot = document.getElementById('p-notes-error');
        clearError(slot);
        try {
            await api(`/api/projects/${encodeURIComponent(prefix)}/passport/note`, { method: 'POST', body: { index: i, advice: p.notes[i].advice, status } });
        } catch (err) { showError(slot, err); return; }
        p.notes[i].status = status;
        // Accepted notes go with every chunk: the count of what they cost follows.
        try { data.notesTokens = (await api(`/api/projects/${encodeURIComponent(prefix)}/passport`)).notesTokens; } catch { /* the count only */ }
        renderNotes();
        refreshTabCounts();
    }

    document.getElementById('p-note-add').addEventListener('click', () => {
        // Written by the person, so accepted from the start.
        p.notes.push({ topic: '', advice: '', status: 'accepted', source: 'hand' });
        notesChanged = true;
        renderNotes();
        notesBody.querySelector(`tr[data-ni="${p.notes.length - 1}"] input`)?.focus();
        markDirty();
    });

    // Notes accepted in another book of the series. The server writes them into
    // the saved passport, so unsaved edits on the page go first.
    const bringPanel = document.getElementById('p-bring-panel');
    document.getElementById('p-note-bring').addEventListener('click', async () => {
        if (dirty) { toast(t('pass.bringSaveFirst'), 'error'); return; }
        let list;
        try { list = await api(`/api/projects/${encodeURIComponent(prefix)}/passport/note-sources`); }
        catch (err) { toast(err.message, 'error'); return; }
        bringPanel.hidden = false;
        bringPanel.innerHTML = `<div class="title">${esc(t('pass.bringHeading'))}</div>
            <div class="cfg-hint">${esc(t('pass.bringHint', { lang: list.language }))}</div>
            <div class="row" style="margin:8px 0">${list.sources.length ? `
                <select id="p-bring-from">${list.sources.map(x => `<option value="${esc(x.prefix)}">${esc(x.prefix)} (${esc(t('pass.bringCount', { n: x.add }))})</option>`).join('')}</select>
                <button id="p-bring-go" class="primary">${esc(t('pass.bringGo'))}</button>`
                : `<span class="cfg-hint">${esc(t('pass.bringNone'))}</span>`}
                <button id="p-bring-close">${esc(t('rev.err.close'))}</button>
            </div>
            <div class="cfg-hint" id="p-bring-bounded"></div>`;
        document.getElementById('p-bring-close').addEventListener('click', () => { bringPanel.hidden = true; });
        const from = document.getElementById('p-bring-from');
        if (!from) return;
        const sayBounded = () => {
            const n = list.sources.find(x => x.prefix === from.value)?.bounded;
            document.getElementById('p-bring-bounded').textContent = n ? t('pass.bringBounded', { n }) : '';
        };
        from.addEventListener('change', sayBounded);
        sayBounded();
        document.getElementById('p-bring-go').addEventListener('click', async (e) => {
            if (dirty) { toast(t('pass.bringSaveFirst'), 'error'); return; }
            e.target.disabled = true;
            let done;
            try { done = await api(`/api/projects/${encodeURIComponent(prefix)}/passport/bring-notes`, { method: 'POST', body: { from: from.value } }); }
            catch (err) { e.target.disabled = false; toast(err.message, 'error'); return; }
            toast(t('pass.bringDone', { n: done.added }), 'ok');
            // Read back whole: the first of the new notes is where the page opens.
            app.removeEventListener('input', onPassportInput);
            await renderPassport(prefix, new URLSearchParams({ note: String(p.notes.length) }));
            refreshTabCounts();
        });
    });

    // Narration fields are addressed by dotted path so the form stays flat.
    // Named and taken off again on the way out: hung anonymously on the page
    // container, it was added on every visit and removed on none, so a second
    // visit had two of them writing into one form — the passport's quieter
    // version of the history's disappearing diff.
    const onPassportInput = (e) => {
        const key = e.target.dataset.p;
        if (key) {
            const parts = key.split('.');
            let obj = p;
            while (parts.length > 1) { const k = parts.shift(); obj[k] = obj[k] || {}; obj = obj[k]; }
            obj[parts[0]] = e.target.value === '' ? null : e.target.value;
            // A marker chosen by hand outranks both the measurement and the
            // model, and has to say so — otherwise the next passport rebuild
            // measures the book again and quietly puts the old one back.
            if (key === 'dialogue.marker' && p.dialogue?.marker) p.dialogue.source = 'hand';
            // Whether a name occurs in the book is answered by searching the
            // book, which this page cannot do. A name typed here has not been
            // checked, and must not keep the previous name's verdict.
            if (key === 'author.name' && p.author) p.author.inText = null;
            markDirty();
            return;
        }
        const noteRow = e.target.closest('tr[data-ni]');
        if (noteRow && e.target.dataset.nf) {
            const n = p.notes[+noteRow.dataset.ni];
            if (e.target.dataset.nf === 'advice') e.target.parentElement.dataset.val = e.target.value;
            n[e.target.dataset.nf] = e.target.value;
            notesChanged = true;
            markDirty();
            return;
        }
        const tr = e.target.closest('tr[data-ci]');
        if (tr && e.target.dataset.cf) {
            const c = p.characters[+tr.dataset.ci];
            // Hand the text to the hidden copy that gives the row its height.
            if (e.target.dataset.cf === 'dossier') e.target.parentElement.dataset.val = e.target.value;
            c[e.target.dataset.cf] = e.target.dataset.cf === 'gender' && e.target.value === '' ? null : e.target.value;
            markDirty();
        }
    };
    app.addEventListener('input', onPassportInput);

    document.getElementById('p-save').addEventListener('click', async () => {
        try {
            // A note with no text says nothing; it would only be dropped on read.
            p.notes = p.notes.filter(n => String(n.advice || '').trim());
            await api(`/api/projects/${encodeURIComponent(prefix)}/passport`, { method: 'PUT', body: p });
            dirty = false;
            dirtyEl.hidden = true;
            toast(t('pass.saved'), 'ok');
            syncNoteDecisions();
            refreshTabCounts();
            if (notesChanged) {
                try { data.notesTokens = (await api(`/api/projects/${encodeURIComponent(prefix)}/passport`)).notesTokens; } catch { /* the count only */ }
                notesChanged = false;
                renderNotes();
            }
        } catch (e) {
            toast(t('gloss.saveError', { msg: e.message }), 'error');
        }
    });

    setCleanup(() => { app.removeEventListener('input', onPassportInput); });
    guardLeaving(() => dirty, t('pass.leaveConfirm'));
}
