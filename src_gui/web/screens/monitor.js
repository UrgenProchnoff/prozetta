/* The monitor: a book's phases, the card of the one chosen, the chunk map, and the log. */

import { app, esc, fmtDate, roundPrefix, findingQuote, glossaryEditText, api, toast, statusLabel, fmtNum, usagePanelHtml, setCrumbs, crumbHome, setBookTabs, refreshTabCounts, setHelp, crumbBook } from '../ui/core.js';
import { setCleanup } from '../ui/router.js';
import { createBookCall } from '../ui/bookcall.js';
import { undecidedFindings, mapMissing, createChatRoute } from '../ui/chat-route.js';
import { phaseCardHtml, wirePhaseCard, phaseSection, factsHtml } from '../ui/phase-card.js';
import { showError } from '../ui/notice.js';
import { translatorGaps, PROVIDER_GROUP } from '../ui/readiness.js';
import { t } from '../i18n.js';
import { ask } from '../ui/dialog.js';

/**
 * A book's phases, the same in both modes. The mode decides what happens
 * inside a phase — who translates, how the glossary and the passport are made
 * — not which phases there are: switching it used to swap one map for another.
 */
const PHASES = ['book', 'prep', 'translate', 'assess', 'fix', 'export'];
const PHASE_LABEL = {
    book: 'ph.book', prep: 'ph.prep', translate: 'mon.stepTranslate',
    assess: 'mon.stepAssess', fix: 'chat.stepFix', export: 'mon.stepExport',
};
/** What a book cannot be finished without; the rest makes it better. */
const SPINE = new Set(['book', 'prep', 'translate', 'export']);
/** The chat tool's step behind a phase, in a chat. */
const CHAT_STEP = { prep: 'c.prep', translate: 'c.batch', fix: 'c.fix' };

/** The phase a running job belongs to, from the stage the server names. */
function phaseOfJob(rs) {
    if (!rs) return null;
    if (rs === 'prep.init' || rs === 'rechunk') return 'book';
    if (['1', 'glossary', 'passport', 'povmap'].includes(rs) || rs.startsWith('prep.')) return 'prep';
    if (rs === '2.advice' || rs === 'batch.fix') return 'fix';
    if (rs === '2' || rs.startsWith('batch.')) return 'translate';
    if (rs === 'review') return 'assess';
    if (rs === 'export') return 'export';
    return null; // the reference check and the clean-up belong to the glossary
}

const LOG_KEY = 'prozetta.monitor.log';

export async function renderMonitor(prefix) {
    const P = encodeURIComponent(prefix);
    setCrumbs(`${crumbHome()} / ${crumbBook(prefix)}`);
    setBookTabs(prefix, 'monitor');
    setHelp('monitor');

    // The main model is chosen in Settings; the monitor names it and says what
    // it still lacks, without calling it.
    let config = null;
    try { config = await api('/api/config'); } catch { /* named as unknown */ }
    const provider = config?.activeProvider || 'local';
    const translatorLabel = t('cfg.group.' + (PROVIDER_GROUP[provider] || 'logic_model'));
    const translatorModel = config?.groups?.find(g => g.id === PROVIDER_GROUP[provider])?.fields.find(f => f.key === 'modelName')?.value || '—';
    const gaps = config ? translatorGaps(config.groups, provider) : [];

    const logOpen = localStorage.getItem(LOG_KEY) !== 'closed';
    app.innerHTML = `
        <div id="m-status" class="mon-status"></div>
        <div class="card pipe-card"><div id="m-steps" class="pipe-steps"></div></div>
        <div id="m-card"></div>
        <div class="monitor-grid ${logOpen ? '' : 'log-closed'}">
            <div>
                <!-- Grouped by the step that made the mark. As one line it put
                     "refused by filter" (the cell's colour, from Translation)
                     beside "refused by the content filter" (a corner, from
                     Extraction), and a reader who knew a chunk had been refused
                     took the wrong one of the two. -->
                <div class="legend">
                    <fieldset class="legend-group" id="m-legend-extract">
                        <legend>${esc(t('mon.stepExtract'))}</legend>
                        <span><span class="dot blocked-dot"></span>${esc(t('legend.blocked'))}</span>
                        <span><span class="dot noterms-dot"></span>${esc(t('legend.noTerms'))}</span>
                    </fieldset>
                    <fieldset class="legend-group">
                        <legend>${esc(t('mon.stepTranslate'))}</legend>
                        <span><span class="dot" style="background:var(--st-success)"></span>${esc(t('status.success'))}</span>
                        <span><span class="dot" style="background:var(--st-best-effort)"></span>${esc(t('status.best_effort'))}</span>
                        <span><span class="dot" style="background:var(--st-in-progress)"></span>${esc(t('status.in_progress'))}</span>
                        <span><span class="dot" style="background:var(--st-blocked)"></span>${esc(t('status.blocked'))}</span>
                        <span><span class="dot" style="background:var(--st-pending)"></span>${esc(t('status.pending'))}</span>
                        <span><span class="dot disputed-dot"></span>${esc(t('legend.disputed'))}</span>
                        <span><span class="legend-scores"><span class="cell-score" data-score="7">7</span>/<span class="cell-score" data-score="8.5">8.5</span>/<span class="cell-score" data-score="9.5">9.5</span></span> ${esc(t('legend.score'))}</span>
                    </fieldset>
                    <fieldset class="legend-group">
                        <legend>${esc(t('mon.stepAssess'))}</legend>
                        <span><span class="dot advice-dot"></span>${esc(t('legend.advice'))}</span>
                        <span><span class="dot fixed-dot"></span>${esc(t('legend.fixed'))}</span>
                    </fieldset>
                </div>
                <div class="grid-hint">${esc(t('mon.gridHint'))}</div>
                <div id="m-grid" class="chunk-grid"><span class="loading">${esc(t('common.loading'))}</span></div>
                <details class="usage-details" open>
                    <summary>${esc(t('usage.heading'))}</summary>
                    <div id="m-usage"></div>
                </details>
            </div>
            <div class="log-col">
                <div class="log-head">
                    <button id="m-log-toggle" class="btn-sm" aria-expanded="${logOpen}">${esc(t(logOpen ? 'ph.logHide' : 'ph.log'))}</button>
                </div>
                <div id="m-log" class="log-pane"></div>
            </div>
        </div>
    `;

    const grid = document.getElementById('m-grid');
    const usageEl = document.getElementById('m-usage');
    const logPane = document.getElementById('m-log');
    const statusEl = document.getElementById('m-status');
    const stepsEl = document.getElementById('m-steps');
    const cardEl = document.getElementById('m-card');
    const gridWrap = document.querySelector('.monitor-grid');

    let summary = null;
    let running = false;
    let activeChunk = null;     // 0-based index parsed from the log
    // The card follows the recommendation until the person picks a phase
    // themselves; then it stays where they put it.
    let phaseChosen = false;
    let selectedPhase = null;
    // Whole-book calls carried by hand, by kind, and which of them are open.
    const bookCalls = {};
    const bookCall = (kind) => (bookCalls[kind] ||= createBookCall(prefix, kind,
        { withOriginal: () => kind === 'translation' && takesOriginal(), onChange: () => drawCard(), onDone: () => refreshGrid() }));
    const manualOpen = new Set();

    // Whether the assessment takes the original along, and what it comes to
    // either way: read once for each state of the translation.
    let original = { stamp: null, data: null };
    const takesOriginal = () => !!original.data?.withOriginal;
    async function loadOriginal(stamp) {
        original = { stamp, data: original.data };
        let data;
        // Not counted, not offered: the assessment goes as it did before.
        try { data = await api(`/api/projects/${P}/review-original`); } catch { data = { withOriginal: false }; }
        if (original.stamp !== stamp) return;
        original.data = data;
        drawCard();
    }
    function originalHtml() {
        const stamp = `${doneOf(summary)}/${summary?.total}/${summary?.glossaryCount}`;
        if (original.stamp !== stamp) loadOriginal(stamp);
        const o = original.data;
        if (!o?.plain) return '';
        // A request already built is one or the other: it is taken back first.
        const built = byHand() && bookCall('translation').built();
        return `<div class="chat-row"><label class="cfg-freeonly"${built ? ` title="${esc(t('rev.originalBuilt'))}"` : ''}>
                <input type="checkbox" id="ph-original" ${o.withOriginal ? 'checked' : ''} ${built ? 'disabled' : ''}> ${esc(t('rev.withOriginal'))}</label>
            <span class="cfg-hint">${esc(t('rev.originalSize', { original: fmtNum(o.original), plain: fmtNum(o.plain) }))}</span></div>
            <div class="cfg-hint">${esc(t(o.part ? 'rev.originalPart' : 'rev.originalWhole'))}</div>`;
    }

    const chatRoute = createChatRoute(prefix, {
        el: cardEl,
        summary: () => summary,
        selected: () => (isChat() ? CHAT_STEP[selectedPhase] : null) || null,
        appendSeparator: (text) => appendSeparator(text),
        onChange: () => drawAll(),
        onJobStarted: () => watchJob(),
        drawCard: () => drawCard(),
    });
    const isChat = () => chatRoute.mode() === 'chat';

    // --- the log, sized to the window and folded away on request ---

    // In two columns the log's column is sticky under the header, so it is
    // sized to fill the window from there down to just above the footer.
    const footerEl = document.querySelector('footer');
    const STICKY_TOP = 56; // .monitor-grid > div:last-child { top }
    function fitLog() {
        const reserved = (footerEl?.offsetHeight || 0) + 20 /* main bottom padding */ + 36 /* the log's own head */;
        const sticky = getComputedStyle(gridWrap.lastElementChild).position === 'sticky';
        const top = sticky ? STICKY_TOP : gridWrap.getBoundingClientRect().top + window.scrollY;
        logPane.style.height = Math.max(320, window.innerHeight - top - reserved) + 'px';
    }
    window.addEventListener('resize', fitLog);
    document.getElementById('m-log-toggle').addEventListener('click', (e) => {
        const open = gridWrap.classList.toggle('log-closed') === false;
        localStorage.setItem(LOG_KEY, open ? 'open' : 'closed');
        e.target.textContent = t(open ? 'ph.logHide' : 'ph.log');
        e.target.setAttribute('aria-expanded', String(open));
        if (open) { fitLog(); logPane.scrollTop = logPane.scrollHeight; }
    });

    /** A rule across the log, so one run is visibly not the previous one. */
    function appendSeparator(text) {
        const div = document.createElement('div');
        div.className = 'log-sep';
        div.textContent = text;
        logPane.appendChild(div);
        logPane.scrollTop = logPane.scrollHeight;
    }

    function appendLog(line) {
        const div = document.createElement('div');
        let cls = '';
        if (/error|fatal/i.test(line)) cls = 'err';
        else if (/warn|rejected|missing|failed/i.test(line)) cls = 'warn';
        else if (/approved|complete|saved/i.test(line)) cls = 'ok';
        div.className = cls;
        // The time the server put in front goes into its own muted span, so
        // the line is still read by its words first.
        const at = /^(\d\d:\d\d:\d\d) (.*)$/s.exec(line);
        if (at) {
            const time = document.createElement('span');
            time.className = 'log-time';
            time.textContent = at[1] + ' ';
            div.append(time, at[2]);
        } else {
            div.textContent = line;
        }
        const atBottom = logPane.scrollTop + logPane.clientHeight >= logPane.scrollHeight - 40;
        logPane.appendChild(div);
        while (logPane.childNodes.length > 1000) logPane.removeChild(logPane.firstChild);
        if (atBottom) logPane.scrollTop = logPane.scrollHeight;

        const m = line.match(/Processing Chunk (\d+)\/\d+/);
        if (m) { activeChunk = parseInt(m[1], 10) - 1; refreshGrid(); }
    }

    // --- where the book stands ---

    const doneOf = s => (s ? s.statuses.success + s.statuses.best_effort : 0);
    const queuedOf = s => (s?.adviceQueue || []).reduce((n, q) => n + q.items.length, 0);
    const queuedChunksOf = s => (s?.adviceQueue || []).filter(q => q.items.length).length;
    const bookModelOn = s => s?.bookModel?.enabled !== false;
    const runningPhase = () => (running ? phaseOfJob(summary?.runningStage) : null);
    const phaseName = ph => t(PHASE_LABEL[ph]);

    // A passport is expected only where one could exist: it is built by a single
    // call to the large model, and with that switched off it cannot be.
    function needsPassport(s) {
        if (!s || !bookModelOn(s)) return false;
        return !s.passport || !!s.passport.broken;
    }

    /**
     * What to do next, as { phase, text, sub, also, link }: `sub` names the step
     * inside the phase, `also` another phase worth going to, `link` a page.
     */
    function recommend(s) {
        const total = s?.total || 0;
        if (!total) return { phase: 'book', text: t('rec.create') };
        const done = doneOf(s);
        if (!s.glossaryCount) {
            if (isChat()) {
                const x = chatRoute.data()?.prep;
                const answered = (x?.prompts || []).filter(p => p.answered).length;
                return { phase: 'prep', sub: 'chat', text: t(!x?.prompts?.length ? 'chat.rec.prep' : answered === x.prompts.length ? 'chat.rec.prepApply' : 'chat.rec.prepAnswers') };
            }
            // A glossary made another way — in one chat, from the whole book —
            // is what extraction would have produced; the step is not owed then.
            if (s.extracted < total) return { phase: 'prep', sub: 'extract', text: t('rec.stage1Incomplete', { done: s.extracted, total }) };
        }
        // Findings still to decide come before the fixes they lead to: a fixes
        // run in the middle of deciding would fix half of what is to be fixed.
        // Accepting the first of twenty used to send the card off to Fixes.
        // So they do halfway through the book, and there the rules they turn into
        // are what the rest is translated by.
        if (undecidedFindings(s)) return { phase: 'assess', text: t('rec.findingsOpen', { n: undecidedFindings(s) }) };
        const assessed = s.translationReview && !s.translationReview.broken;
        if (assessed && done < total) {
            if (s.passport?.proposed) return { phase: 'prep', sub: 'notes', text: t('rec.notesOpen', { n: s.passport.proposed }) };
            if (s.glossaryOpen) return { phase: 'prep', sub: 'findings', text: t('rec.glossaryOpenLate', { n: s.glossaryOpen }) };
        }
        // Advice accepted is work the person has already agreed to; it is said
        // before "the book is translated, assemble it".
        if (queuedOf(s)) return { phase: 'fix', text: isChat() ? t('chat.rec.fix', { n: queuedChunksOf(s) }) : t('rec.adviceQueued', { n: queuedOf(s) }) };
        if (done < total) {
            // What was proposed and not decided reaches nobody: a glossary
            // finding is not in the glossary, a proposed note is in no prompt.
            // Only before translation starts, or after an assessment (above):
            // halfway through, the tabs' counts say it, and the card stays on
            // the work under way.
            if (done === 0 && s.glossaryCount && s.glossaryOpen) return { phase: 'prep', sub: 'findings', text: t('rec.glossaryOpen', { n: s.glossaryOpen }) };
            // The passport decides what a single chunk cannot: who narrates,
            // "ты" or "вы", gendered forms. Only before translation starts:
            // arriving halfway, it makes the second half differ from the first.
            if (!isChat() && s.glossaryCount && needsPassport(s) && done === 0) return { phase: 'prep', sub: 'passport', text: t('rec.noPassport') };
            if (done === 0 && s.passport?.proposed) return { phase: 'prep', sub: 'notes', text: t('rec.notesOpen', { n: s.passport.proposed }) };
            if (mapMissing(s.passport)) return { phase: 'prep', sub: 'povmap', text: t(done ? 'chat.rec.povMapLate' : 'chat.rec.povMap', { n: s.passport.characters }) };
            // The names are worth a look by a person, and nothing tells whether
            // they had one: said beside the way on, not instead of it.
            if (done === 0 && s.glossaryCount) {
                return { phase: 'translate', text: t('rec.canTranslate', { glossary: s.glossaryCount }), link: { href: `#/glossary/${P}`, label: t('ph.openGlossary') } };
            }
            // By a third of the book most of what recurs has come up, and most of
            // the book can still go by what the assessment teaches. Tried on the
            // first 30 chunks of 214: titles, a gender and the setting of names were
            // found there; calques that first occur at chunks 35 and 62 could not be.
            if (bookModelOn(s) && !s.translationReview && total >= 40 && done >= total / 3 && done <= total * 2 / 3) {
                return { phase: 'translate', text: t('rec.assessEarly', { done, total }), also: 'assess' };
            }
            if (isChat()) return { phase: 'translate', text: t('chat.rec.batch', { done, total }) };
            return { phase: 'translate', text: s.glossaryCount ? t('rec.continue', { done, total }) : t('rec.glossaryEmpty') };
        }
        // The assessment is optional, but a book ready to be assembled is the
        // moment to say that there is one.
        if (bookModelOn(s) && !s.translationReview) return { phase: 'export', text: t('rec.allDoneAssess'), also: 'assess' };
        if (bookModelOn(s) && s.translationReview.early) return { phase: 'export', text: t('rec.allDoneAssessWhole'), also: 'assess' };
        return { phase: 'export', text: t('rec.allDone') };
    }

    /** How each phase stands, for the map: { done, sub }. */
    function phaseState(ph, s) {
        const total = s?.total || 0;
        const done = doneOf(s);
        const queued = queuedChunksOf(s);
        switch (ph) {
            case 'book': return { done: total > 0, sub: total ? t('chat.chunksN', { n: total }) : '—' };
            case 'prep': return { done: !!s?.glossaryCount, sub: s?.glossaryCount ? t('mon.stepTermsCount', { n: s.glossaryCount }) : '—' };
            case 'translate': return { done: total > 0 && done >= total, sub: total ? `${done}/${total}` : '—' };
            case 'assess': {
                const r = s?.translationReview;
                return { done: !!(r && !r.broken && !(r.early && done >= total)),
                    sub: r ? (r.broken ? t('mon.assessBroken') : roundPrefix(r.round) + t('mon.assessSub', { n: r.open.length, score: r.score ?? '—' })) : '—' };
            }
            case 'fix': return { done: !!s?.translationReview && !queued && !undecidedFindings(s),
                sub: queued ? t('chat.queuedSub', { n: queued }) : undecidedFindings(s) ? t('chat.undecidedSub', { n: undecidedFindings(s) }) : '—' };
            case 'export': return { done: !!(s?.exported && !s.exported.stale),
                sub: s?.exported ? t(s.exported.stale ? 'mon.exportStale' : 'mon.exportFresh') : '—' };
        }
        return { done: false, sub: '—' };
    }

    // --- the map and the status line ---

    function drawSteps() {
        const rec = recommend(summary).phase;
        const now = runningPhase();
        stepsEl.innerHTML = PHASES.map((ph, i) => {
            const st = phaseState(ph, summary);
            const cls = ['pipe-step', 'clickable', st.done ? 'done' : '', SPINE.has(ph) ? 'spine' : 'optional',
                ph === now ? 'now' : '', ph === selectedPhase ? 'sel' : ''].filter(Boolean).join(' ');
            const title = ph === now ? t('mon.stepRunning', { base: phaseName(ph) })
                : ph === rec ? t('mon.recommendedTag', { base: phaseName(ph) })
                : SPINE.has(ph) ? phaseName(ph) : t('mon.stepOptional', { base: phaseName(ph) });
            const star = ph === rec && ph !== now ? ' <span class="pipe-star">★</span>' : '';
            const line = i < PHASES.length - 1 ? `<div class="pipe-line ${st.done ? 'done' : ''}"></div>` : '';
            return `<div class="${cls}" data-phase="${ph}" title="${esc(title)}" role="button" tabindex="0">
                <span class="pipe-dot">${ph === now ? '' : st.done ? '✓' : ''}</span>
                <span class="pipe-name">${esc(phaseName(ph))}${star}</span>
                <span class="pipe-sub">${esc(st.sub)}</span>
            </div>${line}`;
        }).join('');
    }

    function drawStatus() {
        const s = summary;
        if (!s?.total) { statusEl.innerHTML = ''; return; }
        const now = runningPhase();
        const m = chatRoute.mode();
        statusEl.innerHTML = `
            <span class="mode-switch" title="${esc(t('chat.modeTitle'))}">
                <button data-mode="chat" class="${m === 'chat' ? 'on' : ''}">${esc(t('chat.modeChat'))}</button>
                <button data-mode="chunks" class="${m === 'chunks' ? 'on' : ''}">${esc(t('chat.modeChunks'))}</button>
            </span>
            <span>${esc(t('ph.langLine', { lang: s.metadata?.targetLanguage || '—', suffix: s.metadata?.langSuffix || '—' }))}</span>
            <span>${esc(t('chat.chunksN', { n: s.total }))}</span>
            ${now ? `<button class="btn-inline mon-running" data-goto="${now}">${esc(t('ph.busy', { phase: phaseName(now) }))}</button>`
                : running ? `<span class="mon-running">${esc(t('mon.running'))}</span>` : ''}`;
    }

    function selectPhase(ph) {
        selectedPhase = ph;
        phaseChosen = true;
        drawSteps();
        drawCard();
    }
    stepsEl.addEventListener('click', (e) => {
        const step = e.target.closest('[data-phase]');
        if (step) selectPhase(step.dataset.phase);
    });
    stepsEl.addEventListener('keydown', (e) => {
        const step = e.target.closest('[data-phase]');
        if (step && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); selectPhase(step.dataset.phase); }
    });

    statusEl.addEventListener('click', async (e) => {
        const go = e.target.closest('[data-goto]');
        if (go) { selectPhase(go.dataset.goto); return; }
        const b = e.target.closest('[data-mode]');
        if (b && b.dataset.mode !== chatRoute.mode()) await switchMode(b.dataset.mode);
    });

    const sizeTokens = size => (size ? size.base + size.overflow : 0);

    /**
     * The mode belongs to the book and can be switched at any time. Its chunk
     * size goes with the mode it was cut for: a chat's are several times larger.
     * While nothing is translated the book can be cut again; after, it cannot.
     */
    async function switchMode(m) {
        const c = chatRoute.data();
        let rechunk = false;
        if (c?.chunkSize && c.modeSizes && sizeTokens(c.chunkSize) !== sizeTokens(c.modeSizes[m])) {
            if (c.translatedAny) {
                toast(t('ph.sizeKept', { n: fmtNum(sizeTokens(c.chunkSize)) }), 'ok');
            } else {
                rechunk = await ask({
                    text: t('ph.rechunkAsk', { from: fmtNum(sizeTokens(c.chunkSize)), to: fmtNum(sizeTokens(c.modeSizes[m])),
                        mode: t(m === 'chat' ? 'chat.modeChat' : 'chat.modeChunks') }),
                    confirm: t('ph.rechunk'), cancel: t('ph.keepSize'),
                });
            }
        }
        try {
            const r = await api(`/api/projects/${P}/mode`, { method: 'POST', body: { mode: m, rechunk } });
            if (r.rechunk) { appendSeparator(t('mon.logRunSeparator', { stage: t('ph.rechunk') })); watchJob(); }
        } catch (err) { toast(err.message, 'error'); return; }
        chatRoute.setMode(m);
        phaseChosen = false;
        drawAll();
        if (isChat()) chatRoute.loadDelivery();
    }

    // --- the phase cards ---

    const settingsLink = `<a href="#/settings">${esc(t('nav.settings'))}</a>`;
    /** Which main model does the work chunk by chunk — translating and fixing alike. */
    const translatorLine = () => `<div class="cfg-hint">${esc(t('ph.model', { model: `${translatorLabel} · ${translatorModel}` }))} ${settingsLink}</div>`;
    /** Why the main model cannot be called, or null. */
    const translatorProblem = () => (gaps.length ? { reason: t('ph.noModel', { what: gaps.join(', ') }) + ' ', reasonHtml: settingsLink } : null);

    /** The main action of a phase, disabled while another one runs. */
    function primaryOf(ph, p) {
        if (!p) return null;
        const now = runningPhase() || (running ? ph : null);
        if (running && now !== ph) return { ...p, disabled: true, reason: t('ph.busy', { phase: phaseName(now || ph) }) };
        if (running) return { ...p, disabled: true };
        return p;
    }

    function bookCard() {
        const s = summary;
        const c = chatRoute.data();
        if (s?.total) {
            const size = c?.chunkSize ? fmtNum(Math.round(sizeTokens(c.chunkSize) / 2)) : '?';
            return {
                body: `<div>${esc(t('ph.made', { n: s.total, tokens: size, lang: s.metadata?.targetLanguage || '—', suffix: s.metadata?.langSuffix || '—' }))}</div>
                    <div class="cfg-hint">${esc(t(isChat() ? 'ph.modeChatDesc' : 'ph.modeChunksDesc'))}</div>`,
                menu: c && !c.translatedAny ? [{ action: 'rechunk', label: t('ph.rechunk') }] : [],
            };
        }
        const m = chatRoute.mode();
        const radio = (mode, desc) => `<label class="ph-mode">
                <input type="radio" name="ph-mode" id="ph-mode-${mode}" value="${mode}" ${m === mode ? 'checked' : ''}>
                <span><strong>${esc(t(mode === 'chat' ? 'chat.modeChat' : 'chat.modeChunks'))}</strong>
                <span class="cfg-hint">${esc(t(desc))}</span></span></label>`;
        return {
            body: `<div class="ph-modes">${radio('chunks', 'ph.modeChunksDesc')}${radio('chat', 'ph.modeChatDesc')}</div>
                <div class="chat-row">
                    <label>${esc(t('mon.targetLangLabel'))}
                        <input id="ph-lang" data-keep type="text" value="${esc(c?.defaults?.lang || '')}" placeholder="${esc(t('mon.targetLangPlaceholder'))}" style="width:150px"></label>
                    <label>${esc(t('mon.suffixLabel'))}
                        <input id="ph-suffix" data-keep type="text" value="${esc(c?.defaults?.suffix || '')}" placeholder="rus" style="width:64px" maxlength="20"></label>
                    ${m === 'chat' ? `<label title="${esc(t('chat.chunkTokensHint'))}">${esc(t('chat.chunkTokens'))}
                        <input id="ph-tokens" data-keep type="number" min="200" step="500" value="${c?.defaults?.chunkTokens || 5000}" style="width:90px"></label>` : ''}
                </div>`,
            primary: { label: t('ph.create'), run: () => createProject() },
        };
    }

    const byHand = () => chatRoute.delivery.manual();

    /**
     * One step inside a phase: its name, how it stands, and a way to run it.
     * A large model's step (`call`) goes the way the book's tabs say: by hand,
     * its button opens the request to carry, under the row.
     */
    function stepRow({ name, state, optional, run, call, link, primary }) {
        const label = call && byHand() ? t('rev.build') : t('ph.run');
        return `<div class="ph-row">
            <span class="ph-row-name">${esc(name)}${optional ? ` <span class="cfg-hint">${esc(t('ph.optional'))}</span>` : ''}</span>
            <span class="ph-row-state">${esc(state || '')}</span>
            <span class="spacer"></span>
            ${link || ''}
            ${run && !primary && !(call && byHand() && manualOpen.has(call)) ? `<button data-run="${run}" ${running ? 'disabled' : ''}>${esc(label)}</button>` : ''}
        </div>
        ${call && byHand() && manualOpen.has(call) ? bookCall(call).html() : ''}`;
    }

    /** The tabs of how the large model's requests go, where a card has any. */
    const deliveryHtml = () => chatRoute.deliverySection();

    /** Run a large model's step, or, by hand, open its request and build it. */
    async function runCall(stage) {
        const kind = BOOK_CALL_KIND[stage];
        if (kind && byHand()) {
            manualOpen.add(kind);
            if (!bookCall(kind).built()) await bookCall(kind).build();
            drawCard();
            return;
        }
        await runStage(stage);
    }

    function prepCard(rec) {
        const s = summary;
        const total = s?.total || 0;
        const sub = rec.phase === 'prep' ? rec.sub : null;
        const rows = [];
        let primary = null;
        let preparation = '';
        if (isChat()) {
            preparation = chatRoute.body('c.prep');
            // Once the glossary is made, preparing again is a choice (⋯ menu),
            // not the next thing to do — unless a new round is under way.
            const x = chatRoute.data()?.prep;
            const underWay = x?.prompts?.some(q => !q.answered);
            const p = !s?.glossaryCount || underWay ? chatRoute.primary('c.prep') : null;
            if (p) primary = { ...p, run: () => chatRoute.start('c.prep') };
        } else {
            const gap = translatorProblem();
            rows.push(stepRow({ name: t('ph.extract'), state: !total ? '—' : s.byChunk ? `${s.extracted}/${total}` : '', run: '1', primary: sub === 'extract' }));
            if (sub === 'extract') primary = gap ? { label: t('ph.extractRun'), disabled: true, ...gap } : { label: t('ph.extractRun'), run: () => runStage('1') };
        }
        rows.push(stepRow({ name: t('ph.checkNames'), state: s?.glossaryCount ? t('mon.stepTermsCount', { n: s.glossaryCount }) : '',
            link: `<a class="btn" href="#/glossary/${P}">${esc(t('ph.openGlossary'))}</a>` }));
        if (bookModelOn(s) && s?.glossaryCount) {
            const r = s.glossaryReview;
            rows.push(stepRow({ name: t('ph.assessGlossary'), optional: sub !== 'findings', run: 'glossary', call: 'glossary',
                state: r ? (r.broken ? t('mon.reviewBroken') : roundPrefix(r.round) + (r.score != null ? t('mon.reviewSubScore', { n: s.glossaryOpen, score: r.score }) : t('mon.reviewSub', { n: s.glossaryOpen }))) : '' }));
        }
        if (!isChat() && bookModelOn(s) && total) {
            const pp = s.passport;
            rows.push(stepRow({ name: t('ph.passport'), optional: sub !== 'passport', run: 'passport', call: 'passport', primary: sub === 'passport',
                state: pp ? (pp.broken ? t('mon.passportBroken') : t('mon.passportSub', { n: pp.characters, person: t('mon.person.' + (pp.person || 'unknown')) })) : '' }));
            // By hand, once the request is open its own box has the button to press.
            if (sub === 'passport') {
                primary = !byHand() ? callPrimary(t('ph.passportRun'), 'passport')
                    : manualOpen.has('passport') ? null : { label: t('ph.passportBuild'), run: () => runCall('passport') };
            }
        }
        if (s?.passport?.proposed) {
            rows.push(stepRow({ name: t('ph.passportNotes'), state: t('mon.reviewSub', { n: s.passport.proposed }),
                link: sub === 'notes' ? '' : `<a class="btn" href="#/passport/${P}">${esc(t('chat.toPassport'))}</a>` }));
        }
        // Deciding is done on the page where the findings are: the way there is the next thing to do.
        if (sub === 'findings') primary = { label: t('ph.decideFindings'), run: () => { location.hash = `#/glossary/${P}`; } };
        if (sub === 'notes') primary = { label: t('ph.decideNotes'), run: () => { location.hash = `#/passport/${P}`; } };
        if (mapMissing(s?.passport)) {
            rows.push(stepRow({ name: t('ph.povmap'), state: '', link: `<a class="btn" href="#/passport/${P}">${esc(t('chat.toPassport'))}</a>` }));
        }
        const tabs = !isChat() && bookModelOn(s) && total ? deliveryHtml() : '';
        return { body: preparation + tabs + phaseSection(t(isChat() ? 'ph.secAfter' : 'ph.secSteps'), rows.join('')),
            primary, menu: isChat() ? chatRoute.menu('c.prep') : [] };
    }

    /** Words of the original left in the translation: said, not judged — some are meant. */
    function foreignHtml() {
        const list = summary?.foreignWords || [];
        if (!list.length) return '';
        const shown = list.slice(0, 30).map(f => `<a href="#/chunk/${P}/${f.chunk}">#${f.chunk + 1}</a> — ${esc(f.words.join(', '))}`).join('; ');
        return `<div class="cfg-hint ph-gap" id="ph-foreign">${esc(t('ph.foreign'))} ${shown}${list.length > 30 ? ' …' : ''}</div>`;
    }

    function translateCard() {
        const s = summary;
        const total = s?.total || 0;
        const done = doneOf(s);
        if (isChat()) {
            // Nothing left to send once every chunk is in and no turn waits.
            const b = chatRoute.data()?.batch;
            const waiting = b?.turns?.at(-1) && !b.turns.at(-1).importedAt;
            const p = total && done >= total && !waiting && !b?.redo
                ? { label: t('ph.translate'), disabled: true, reason: t('ph.allTranslated') } : chatRoute.primary('c.batch');
            return { body: chatRoute.body('c.batch') + foreignHtml(), primary: p && { ...p, run: () => chatRoute.start('c.batch') },
                menu: [...chatRoute.menu('c.batch'), { action: 'reset', label: t('ph.resetTranslation'), danger: true, disabled: !done }] };
        }
        const gap = translatorProblem();
        const all = total > 0 && done >= total;
        return {
            body: factsHtml([t('ph.progress', { done, total }), s?.statuses?.blocked ? t('ph.blocked', { n: s.statuses.blocked }) : '']) + translatorLine() + foreignHtml(),
            primary: gap ? { label: t('ph.translate'), disabled: true, ...gap }
                : all ? { label: t('ph.translate'), disabled: true, reason: t('ph.allTranslated') }
                : { label: t('ph.translate'), run: () => runStage('2', { only: 'new' }) },
            menu: [{ action: 'reset', label: t('ph.resetTranslation'), danger: true, disabled: !done }],
        };
    }

    /** A large model's step as a card's main button: sent the way the tabs say, if they can. */
    function callPrimary(label, stage) {
        const why = chatRoute.delivery.problem();
        return why ? { label, disabled: true, reason: why } : { label, run: () => runStage(stage) };
    }

    function assessCard() {
        const s = summary;
        const done = doneOf(s);
        const call = bookCall('translation');
        // By hand the request is built here and carried; its paste box's own
        // button takes the answer, so the card has no main button meanwhile.
        const primary = !bookModelOn(s) ? { label: t('ph.assessRun'), disabled: true, reason: t('ph.bookOff') + ' ', reasonHtml: settingsLink }
            : !done ? { label: t('ph.assessRun'), disabled: true, reason: t('ph.needTranslation') }
            : byHand() ? (call.built() ? null : { label: t('rev.build'), run: () => runCall('review') })
            : callPrimary(t('ph.assessRun'), 'review');
        const tabs = bookModelOn(s) && done ? deliveryHtml() : '';
        const manual = byHand() && manualOpen.has('translation') ? call.html() : '';
        // The findings under the button, not above it: there may be sixty.
        const options = bookModelOn(s) && done ? originalHtml() : '';
        // Until its size is known the box is not there, and neither is the choice.
        if (primary && !primary.disabled && !original.data) Object.assign(primary, { disabled: true, reason: t('rev.originalCounting') });
        return { body: tabs + phaseSection(t('ph.secOptions'), options) + phaseSection(t('ph.secRequests'), manual), tail: phaseSection(t('ph.secFindings'), findingsHtml()), primary };
    }

    function fixCard() {
        const s = summary;
        const queued = queuedOf(s);
        const common = queueHtml() + ownAdviceHtml();
        if (isChat()) {
            const p = chatRoute.primary('c.fix');
            return { body: chatRoute.body('c.fix', { afterLead: common }), primary: p && { ...p, run: () => chatRoute.start('c.fix') }, menu: chatRoute.menu('c.fix') };
        }
        const gap = translatorProblem();
        return {
            body: common + translatorLine(),
            primary: !queued ? { label: t('ph.fixRun'), disabled: true, reason: t('ph.queueEmpty') }
                : gap ? { label: t('ph.fixRun'), disabled: true, ...gap }
                : { label: t('ph.fixRun'), run: () => runStage('2', { only: 'advice' }) },
        };
    }

    function exportCard() {
        const s = summary;
        const done = doneOf(s);
        return {
            body: factsHtml([s?.exported ? t(s.exported.stale ? 'ph.exportStale' : 'ph.exportFresh', { at: s.exported.at ? fmtDate(s.exported.at) : '' }) : t('ph.exportNone')])
                + `<div class="chat-row ph-gap">
                    <a class="btn ${done ? '' : 'disabled'}" href="/api/projects/${P}/output" ${done ? '' : `title="${esc(t('mon.downloadDisabled'))}"`}>${esc(t('ph.download'))}</a>
                    <span class="cfg-hint">${esc(t('ph.fb2'))}</span> <a href="#/book/${P}">${esc(t('book.crumb'))}</a>
                </div>`,
            primary: done ? { label: t('ph.exportRun'), run: () => runStage('export') } : { label: t('ph.exportRun'), disabled: true, reason: t('ph.needTranslation') },
        };
    }

    // Drawing the card while someone types in it would take their caret away:
    // during a run the book's state is read every few seconds. It waits for
    // them to leave the field.
    let drawPending = false;
    const typing = () => {
        const a = document.activeElement;
        return a && cardEl.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== 'radio' && a.type !== 'checkbox';
    };
    cardEl.addEventListener('focusout', () => setTimeout(() => { if (drawPending && !typing()) drawCard(); }, 0));

    let drawnPhase = null;
    function drawCard() {
        if (!selectedPhase) { cardEl.innerHTML = ''; return; }
        if (typing()) { drawPending = true; return; }
        drawPending = false;
        const rec = recommend(summary);
        const ph = selectedPhase;
        const spec = { book: bookCard, prep: () => prepCard(rec), translate: translateCard, assess: assessCard, fix: fixCard, export: exportCard }[ph]();

        // What was typed into the card stays when it is drawn again, and so
        // does a box for carrying a call by hand, with its prompt and answer.
        const keep = {};
        // So does an error, until it is closed or the action tried again: the
        // element itself, which an action still running may yet write to.
        const errorSlot = ph === drawnPhase ? cardEl.querySelector('.phase-error') : null;
        if (ph === drawnPhase) {
            cardEl.querySelectorAll('[data-keep]').forEach(i => { if (i.id) keep[i.id] = i.type === 'checkbox' || i.type === 'radio' ? i.checked : i.value; });
        }
        drawnPhase = ph;

        const now = runningPhase();
        const creating = running && !summary?.total;
        const goTo = to => ` <button class="btn-inline" data-goto="${to}">${esc(t('ph.goTo', { phase: phaseName(to) }))}</button>`;
        cardEl.innerHTML = phaseCardHtml({
            title: phaseName(ph),
            // Cutting a long book takes a while, and there is no map to watch yet.
            next: creating ? t('rec.cutting') : rec.text,
            nextHtml: creating ? '' : rec.phase !== ph ? goTo(rec.phase)
                : rec.also ? goTo(rec.also)
                    : rec.link ? ` <a class="btn-inline" href="${rec.link.href}">${esc(rec.link.label)}</a>` : '',
            body: spec.body,
            tail: spec.tail,
            primary: primaryOf(ph, spec.primary),
            stop: running && (now === ph || !now) ? {} : null,
            menu: spec.menu || [],
        });
        if (errorSlot) cardEl.querySelector('.phase-error')?.replaceWith(errorSlot);
        for (const [id, v] of Object.entries(keep)) {
            const i = cardEl.querySelector('#' + CSS.escape(id));
            if (!i) continue;
            if (i.type === 'checkbox' || i.type === 'radio') i.checked = v; else if (v !== '') i.value = v;
        }
        Object.values(bookCalls).forEach(c => c.wire(cardEl));
        wirePhaseCard(cardEl, {
            primary: () => spec.primary?.run?.(),
            stop: stopRun,
            menu: (action) => onMenu(action),
        });
        if (CHAT_STEP[ph] && isChat()) chatRoute.afterDraw();
    }

    const cardError = (err) => { const slot = cardEl.querySelector('.phase-error'); if (slot) showError(slot, err); };

    async function onMenu(action) {
        if (action === 'reset') return resetTranslation();
        if (action === 'rechunk') {
            const r = await api(`/api/projects/${P}/mode`, { method: 'POST', body: { mode: chatRoute.mode(), rechunk: true } });
            if (r.rechunk) { appendSeparator(t('mon.logRunSeparator', { stage: t('ph.rechunk') })); watchJob(); }
            return;
        }
        await chatRoute.perform(action);
    }

    // The card's own buttons: a step inside a phase, a box for carrying a call
    // by hand, the way to the recommended phase, the review's findings, the queue.
    // Acting in a card keeps it: from the first click in it, the card no longer
    // follows the recommendation, which a decision taken there is apt to move.
    cardEl.addEventListener('click', () => { if (selectedPhase) phaseChosen = true; }, true);

    cardEl.addEventListener('click', async (e) => {
        const go = e.target.closest('[data-goto]');
        if (go) { selectPhase(go.dataset.goto); return; }
        const run = e.target.closest('[data-run]');
        if (run) {
            try { await runCall(run.dataset.run); } catch (err) { cardError(err); }
            return;
        }
        if (e.target.closest('[data-queue="remove"]')) return removeQueued(e.target.closest('[data-queue="remove"]'));
        if (e.target.closest('[data-rev]')) return decideFinding(e.target.closest('[data-rev]'));
        if (e.target.id === 'man-preview') return ownAdvice(e.target, true);
        if (e.target.id === 'man-add') return ownAdvice(e.target, false);
    });

    // Before the project exists: the mode picked redraws the map, and the
    // suffix follows the language until it is typed into.
    let suffixTouched = false;
    let modeTouched = false;
    cardEl.addEventListener('change', (e) => {
        if (e.target.id === 'ph-original') {
            original.data.withOriginal = e.target.checked;
            // While a job keeps the project's file, the page alone remembers.
            api(`/api/projects/${P}/review-original`, { method: 'POST', body: { withOriginal: e.target.checked } }).catch(() => {});
        }
        if (e.target.name === 'ph-mode') { modeTouched = true; chatRoute.setMode(e.target.value); drawAll(); }
    });
    cardEl.addEventListener('input', (e) => {
        if (e.target.id === 'ph-suffix') suffixTouched = true;
        if (e.target.id !== 'ph-lang' || suffixTouched) return;
        const ascii = e.target.value.toLowerCase().replace(/[^a-z]/g, '').slice(0, 3);
        const suffix = cardEl.querySelector('#ph-suffix');
        // A name in other letters gives no suffix; the last one would name another language's file.
        if (suffix) suffix.value = ascii || (e.target.value === chatRoute.data()?.defaults?.lang ? chatRoute.data().defaults.suffix : '');
    });

    /** Create the project, in the mode picked, cut at its size. */
    async function createProject() {
        const val = id => cardEl.querySelector('#' + id)?.value.trim() || undefined;
        const tokens = val('ph-tokens');
        // The language is set once: not taken from the settings behind the person's back.
        if (!val('ph-lang') || !val('ph-suffix')) throw new Error(t('ph.needLang'));
        await chatRoute.init({ mode: chatRoute.mode(), lang: val('ph-lang'), suffix: val('ph-suffix'), tokens: tokens ? Number(tokens) : undefined });
        // The project card has nothing more to do: the card goes on to the next phase.
        phaseChosen = false;
    }

    // --- running the pipeline's stages ---

    // Returns a warning if the chosen stage breaks the recommended order, or null.
    function preflight(stage, s) {
        // Rebuilding a passport replaces everything the editor invites you to
        // correct. The stage keeps a backup, but a call is spent either way.
        if (stage === 'passport') return s?.passport?.edited ? t('pre.passportEdited') : null;
        if (stage !== '2') return null;
        if (!s || s.total === 0) return t('pre.notCreated');
        if (s.extracted < s.total && !s.glossaryCount) return t('pre.stage1Incomplete', { done: s.extracted, total: s.total });
        if (!s.glossaryCount) return t('pre.glossaryEmpty');
        // Not on a resumed book: the choice was made, and a dialog on every
        // restart is nagging rather than warning.
        const started = doneOf(s);
        if (needsPassport(s) && started === 0) return t('pre.noPassport');
        // The glossary answering one question twice. Warned, never blocked.
        if (s.glossaryForms?.groups && started === 0) {
            const worst = s.glossaryForms.top?.[0];
            return t('pre.glossaryForms', {
                n: s.glossaryForms.groups,
                example: worst ? worst.entries.map(e => `${e.original} → ${e.translation}`).join('  /  ') : '',
            });
        }
        return null;
    }

    const STAGE_NAME = { '1': 'ph.extract', glossary: 'ph.assessGlossary', passport: 'ph.passport', '2': 'mon.stepTranslate', review: 'mon.stepAssess', export: 'mon.stepExport' };
    const BOOK_CALL_KIND = { glossary: 'glossary', passport: 'passport', review: 'translation' };

    /** Start a stage of the pipeline. Throws, to the card, what stops it. */
    async function runStage(stage, extra = {}) {
        const warning = preflight(stage, summary);
        if (warning && !await ask(warning)) return;
        const name = stage === '2' && extra.only === 'advice' ? t('chat.stepFix') : t(STAGE_NAME[stage]);
        // A large model's step goes the way the book's tabs say.
        const route = BOOK_CALL_KIND[stage] ? chatRoute.delivery.route() : null;
        const res = await api('/api/run', { method: 'POST', body: { prefix, stage, ...extra, ...(route ? { route } : {}),
            ...(stage === 'review' && takesOriginal() ? { withOriginal: true } : {}) } });
        // Too big for the way chosen: not a dead end — by hand, or by another
        // provider, it may well go.
        if (res && res.tooLarge) {
            throw new Error((stage === 'review' && takesOriginal() ? t('rev.originalTooLarge') + ' ' : '') + t('mon.tooLargeForApi', { stage: name, tokens: fmtNum(res.tokens), budget: fmtNum(res.budget) }));
        }
        appendSeparator(t('mon.logRunSeparator', { stage: name }));
        toast(t('mon.stageStarted', { stage: name }), 'ok');
        watchJob();
    }

    async function stopRun() {
        if (!await ask({ text: t('mon.stopConfirm'), confirm: t('dlg.stop') })) return;
        await api(`/api/projects/${P}/stop`, { method: 'POST' });
    }

    async function resetTranslation() {
        if (running) throw new Error(t('mon.resetWhileRunning'));
        if (!await ask({ text: t('mon.resetConfirm'), confirm: t('dlg.reset'), danger: true })) return;
        const r = await api(`/api/projects/${P}/reset-stage1`, { method: 'POST' });
        toast(t('mon.resetDone', { modified: r.modified, total: r.total }), 'ok');
        refreshGrid();
    }

    // --- the chunk map ---

    function drawUsage() {
        usageEl.innerHTML = usagePanelHtml(summary?.metadata?.usage);
    }
    function drawGrid() {
        drawUsage();
        document.getElementById('m-legend-extract').hidden = isChat() || summary?.byChunk === false;
        if (!summary) {
            grid.innerHTML = `<span class="loading">${esc(t('mon.gridEmpty'))}</span>`;
            return;
        }
        // Score colour is a continuous hue ramp (red → orange → yellow-green → green)
        // anchored at the pipeline decision thresholds, so even close scores
        // (9.2 vs 9.3) get a slightly different tone.
        const approval = summary.scoreThresholds?.approval ?? 9.1;
        const redraft = summary.scoreThresholds?.redraft ?? 7.5;
        const scoreHue = s => {
            const x = Math.min(10, Math.max(0, s));
            const pts = [[0, 0], [redraft, 45], [approval, 100], [10, 145]];
            let h = 145;
            for (let i = 1; i < pts.length; i++) {
                if (x <= pts[i][0]) {
                    const [x0, h0] = pts[i - 1], [x1, h1] = pts[i];
                    h = x1 <= x0 ? h1 : h0 + (h1 - h0) * (x - x0) / (x1 - x0);
                    break;
                }
            }
            return Math.round(h);
        };
        // The scored cell is tinted with the ramp: dark fill + saturated border,
        // matching the brightness of the plain status colours around it.
        const cellTint = s => {
            const h = scoreHue(s);
            return `background:hsl(${h}, 52%, 24%);border-color:hsl(${h}, 60%, 45%)`;
        };
        // Recolour the legend samples with the same ramp.
        document.querySelectorAll('.legend .cell-score[data-score]').forEach(el => {
            el.style.color = `hsl(${scoreHue(parseFloat(el.dataset.score))}, 75%, 66%)`;
        });
        grid.innerHTML = summary.chunks.map(c => {
            const termsValue = c.extracted
                ? (c.nTerms != null ? t('mon.chunkTermsYes', { n: c.nTerms }) : t('mon.chunkTermsYesNoCount'))
                : t('mon.chunkTermsNo');
            const title = t('mon.chunkTitle', { n: c.i + 1, status: statusLabel(c.status) })
                + (summary.byChunk ? '\n' + t('mon.chunkTerms', { value: termsValue }) : '')
                + (c.blocked ? '\n' + t('mon.chunkBlocked') + (c.blockedBy ? ' ' + t('mon.chunkBlockedBy', { model: c.blockedBy }) : '') : '')
                + (c.status === 'blocked' ? '\n' + t('mon.chunkTransBlocked') + (c.translationBlockedBy ? ' ' + t('mon.chunkTransBlockedBy', { model: c.translationBlockedBy }) : '')
                    : c.translationBlockedBy ? '\n' + t('mon.chunkReworkBlocked', { model: c.translationBlockedBy }) : '')
                + (c.disputed ? '\n' + t('mon.chunkDisputed') : '')
                + (c.advice ? '\n' + t('mon.chunkAdvice', { n: c.advice }) : '')
                + (c.fixed ? '\n' + t('mon.chunkFixed') : '')
                + (c.score != null ? t('mon.chunkScore', { score: c.score }) : '')
                + (c.attempts ? t('mon.chunkSteps', { n: c.attempts }) : '')
                + `\n${c.preview}`;
            // A perfect score is not news. Measured over 337 chunks of five
            // finished books, 274 of the 324 scored ones read exactly 10 and
            // another 46 sit above 9.5 — so a number on every cell was the same
            // number on every cell, and the four that scored 9.0 hid among them.
            // Shown only below 10, it means something again. A chunk the content
            // filter refused keeps the 10 it earned before anyone objected to
            // it, and painting that would make it look finished.
            const scored = c.score != null && c.score < 10 && c.status !== 'blocked';
            const scoreHtml = scored
                ? `<span class="cell-score">${Math.round(c.score * 10) / 10}</span>`
                : '';
            const corners = (c.fixed ? '<span class="c-fixed"></span>' : '')
                + (c.disputed ? '<span class="c-disputed"></span>' : '');
            // With the glossary made in a chat no chunk is extracted on its own,
            // and the corner would mark every one of them.
            return `<a class="chunk-cell s-${c.status} ${c.extracted || isChat() || !summary.byChunk ? '' : 'no-terms'} ${c.blocked ? 'blocked' : ''} ${c.advice ? 'advice' : ''} ${c.i === activeChunk && running ? 'active' : ''}"
                ${scored ? `style="${cellTint(c.score)}"` : ''}
                href="#/chunk/${P}/${c.i}" title="${esc(title)}">${c.i + 1}${scoreHtml}${corners}</a>`;
        }).join('');
    }

    // --- the review's findings (Assessment) ---

    /**
     * The whole-book review: its verdict, and the findings still open. Each
     * finding is a decision, not a notification: accepted, its advice is queued
     * on the chunk for Fixes; dismissed, it goes to the folded list below.
     */
    function findingsHtml() {
        const r = summary?.translationReview;
        if (!r || r.broken) return r?.broken ? `<div class="cfg-hint">${esc(t('mon.assessBroken'))}</div>` : '';

        const queued = queuedOf(summary);
        // An accepted finding leaves the list: it is in the queue, on the Fixes
        // card, with its own way back out. It stays a finding until the fix is
        // made and its quote is gone, so taking it out of the queue brings it back.
        const waiting = r.open.filter(f => !f.queued);
        const verdict = [
            r.round ? t('rev.round', { n: r.round }) : null,
            r.score != null ? t('rev.score', { score: r.score }) : null,
            t(r.bilingual ? 'rev.wasBilingual' : 'rev.wasPlain'),
            t('rev.counts', { open: waiting.length, done: r.done, hidden: r.hidden }),
            queued ? t('rev.queued', { n: queued }) : null,
        ].filter(Boolean).join(' · ');

        const where = { glossary: `#/glossary/${P}`, passport: `#/passport/${P}` };
        // Where the model ranked the finding — it lists them worst first — while
        // the list itself stays in book order.
        const rankBadge = f => (f.rank && r.total)
            ? `<span class="rev-rank" title="${esc(t('rev.rankTitle', { n: f.rank, total: r.total }))}">${f.rank}/${r.total}</span>` : '';
        // A rule under the last finding of each chunk, so a block of findings on
        // one chunk reads as a block. The list is already ordered by chunk.
        const lastOfChunk = new Set();
        waiting.forEach((f, i) => { if (waiting[i + 1]?.chunk !== f.chunk) lastOfChunk.add(f.key); });
        const rows = waiting.map(f => {
            // Anything carrying advice can be queued on its chunk, whatever scope
            // the model filed it under — it gets that wrong. The link to the page
            // it names stays alongside for the ones that really belong there.
            const transfer = f.glossaryEdits?.length && !f.sent ? 'toGlossary'
                : f.scope === 'passport' && (f.note || f.advice) ? 'toPassport' : null;
            const act = [
                f.advice ? `<button class="primary" data-rev="accept" data-key="${esc(f.key)}">${esc(t('rev.accept'))}</button>` : '',
                transfer
                    ? `<button class="primary" data-rev="${transfer}" data-key="${esc(f.key)}" title="${esc(t('rev.' + transfer + 'Title'))}">${esc(t('rev.' + transfer))}</button>`
                    : f.scope !== 'chunk' ? `<a class="btn" href="${where[f.scope]}${f.scope === 'glossary' && f.sent && f.glossaryKey ? `?finding=${encodeURIComponent(f.glossaryKey)}` : ''}">${esc(t('rev.goTo.' + f.scope))}</a>` : '',
                // Fixing the glossary changes nothing already translated, so the
                // finding also offers the work that would. The count is the bill.
                f.affects ? `<button data-rev="queueTerm" data-key="${esc(f.key)}">${esc(t('rev.queueTerm', { n: f.affects }))}</button>` : '',
                // Dealt with, as opposed to wrong.
                `<button data-rev="handled" data-key="${esc(f.key)}">${esc(t('rev.handled'))}</button>`,
            ].filter(Boolean).join(' ');
            return `<div class="rev-item${lastOfChunk.has(f.key) ? ' rev-chunk-end' : ''}">
                <div class="rev-head">
                    <span class="badge b-${f.scope === 'chunk' ? 'best_effort' : 'disputed'}">${esc(t('rev.scope.' + f.scope))}</span>
                    <a class="btn" href="#/chunk/${P}/${f.chunk}?finding=${encodeURIComponent(f.key)}"
                       title="${esc(t('rev.goToQuote'))}">${f.chunk + 1}</a>
                    ${rankBadge(f)}
                    <span class="rev-issue">${esc(f.issue)}</span>
                    ${f.sent ? `<span class="badge b-success" title="${esc(t('rev.sentHint'))}">${esc(t('rev.sentBadge'))}</span>` : ''}
                    <span class="spacer"></span>
                    ${act}
                    <button data-rev="dismiss" data-key="${esc(f.key)}">${esc(t('rev.dismiss'))}</button>
                </div>
                ${f.term ? `<div class="rev-term">${esc(t('rev.term', { term: f.term }))}</div>` : ''}
                ${findingQuote(f)}
                <div class="rev-problem">${esc(f.problem)}</div>
                ${f.advice ? `<div class="rev-advice">→ ${esc(f.advice)}</div>` : ''}
                ${(f.glossaryEdits || []).map(g => `<div class="rev-advice">✎ ${esc(t('rev.glossaryEdit', { edit: glossaryEditText(g) }))}</div>`).join('')}
                ${f.note ? `<div class="rev-advice">📝 ${esc(f.note.topic ? `${f.note.topic}: ${f.note.advice}` : f.note.advice)}${
                    ['from', 'until'].filter(k => f.note[k]).map(k => `<div class="cfg-hint">${esc(t('rev.noteBound.' + k, { quote: f.note[k] }))}</div>`).join('')}</div>` : ''}
            </div>`;
        }).join('');

        // The ones closed, dismissed or done, foldable and out of the way. Read off the page
        // before it is replaced: a fold that shut itself after every "restore"
        // would make taking back three findings a matter of opening it three times.
        const decidedOpen = document.getElementById('rev-decided')?.open ?? false;
        const decidedRows = (r.decided || []).map(f => `
            <div class="rev-item">
                <div class="rev-head">
                    <span class="badge">${esc(t('rev.closed.' + f.closed))}</span>
                    <span class="badge b-${f.scope === 'chunk' ? 'best_effort' : 'disputed'}">${esc(t('rev.scope.' + f.scope))}</span>
                    <a class="btn" href="#/chunk/${P}/${f.chunk}"
                       title="${esc(t('rev.goToQuote'))}">${f.chunk + 1}</a>
                    ${rankBadge(f)}
                    <span class="rev-issue">${esc(f.issue)}</span>
                    <span class="spacer"></span>
                    <button data-rev="restore" data-key="${esc(f.key)}">${esc(t('rev.restore'))}</button>
                </div>
                <div class="rev-quote">«${esc(f.quote)}»</div>
                <div class="rev-problem">${esc(f.problem)}</div>
            </div>`).join('');
        const decidedBox = decidedRows
            ? `<details id="rev-decided" class="usage-details rev-dismissed" ${decidedOpen ? 'open' : ''}>
                <summary>${esc(t('rev.decidedHeading', { n: r.decided.length }))}</summary>
                <div>${decidedRows}</div>
            </details>`
            : '';
        // The rounds before this one, by how much of each was turned down: the
        // share grows as the reviewer runs out of real things to find.
        const past = [...(r.rounds || []), { round: r.round, done: r.done, dismissed: r.hidden }]
            .filter(x => x.done + x.dismissed)
            .map(x => t('rev.roundShare', { n: x.round ?? '?', dismissed: x.dismissed, decided: x.done + x.dismissed }));
        const history = r.rounds?.length && past.length ? `<div class="cfg-hint">${esc(t('rev.rounds', { list: past.join(', ') }))}</div>` : '';
        return `<div class="rev-verdict cfg-hint">${esc(verdict)}</div>
            ${history}
            ${r.spent ? `<div class="cfg-hint">${esc(t('rev.spent'))}</div>` : ''}
            ${r.summary ? `<div class="rev-summary">${esc(r.summary)}</div>` : ''}
            ${rows || `<div class="cfg-hint">${esc(t('rev.allHandled'))}</div>`}
            ${decidedBox}`;
    }

    async function decideFinding(btn) {
        btn.disabled = true;
        try {
            const res = await api(`/api/projects/${P}/translation-review/decide`,
                { method: 'POST', body: { key: btn.dataset.key, action: btn.dataset.rev } });
            toast({
                accept: () => t('rev.accepted', { chunk: res.chunk + 1 }),
                dismiss: () => t('rev.dismissed'),
                restore: () => t('rev.restored'),
                handled: () => t('rev.markedDone'),
                queueTerm: () => t('rev.termQueued', { n: res.queued }),
                toGlossary: () => t('rev.sentToGlossary', { n: res.sent }),
                toPassport: () => t('rev.sentToPassport'),
            }[btn.dataset.rev](), 'ok');
            // Carried to the page where it is decided: on to it, at that very
            // proposal, rather than leaving it to be looked for there.
            if (btn.dataset.rev === 'toGlossary') { location.hash = `#/glossary/${P}?finding=${encodeURIComponent(res.glossaryKey)}`; return; }
            if (btn.dataset.rev === 'toPassport') { location.hash = `#/passport/${P}?note=${res.note}`; return; }
            refreshGrid();
            refreshTabCounts();
        } catch (err) {
            btn.disabled = false;
            cardError(err);
        }
    }

    // --- the queue and advice of one's own (Fixes) ---

    /**
     * What the next fixes run will act on, as a list that can be emptied. Drawn
     * from the queue itself rather than from the review: advice outlives the
     * findings it came from.
     */
    function queueHtml() {
        const queue = summary?.adviceQueue || [];
        const total = queue.reduce((n, q) => n + q.items.length, 0);
        if (!total) return '';
        const rows = queue.map(q => q.items.map(a => `
            <div class="rev-item">
                <div class="rev-head">
                    <a class="btn" href="#/chunk/${P}/${q.chunk}">${q.chunk + 1}</a>
                    <span class="rev-issue">${esc(a.issue === 'manual' ? t('rev.manualIssue') : (a.issue || ''))}</span>
                    ${a.term ? `<span class="rev-term">${esc(t('rev.term', { term: a.term }))}</span>` : ''}
                    <span class="spacer"></span>
                    <button data-queue="remove" data-chunk="${q.chunk}" data-key="${esc(a.key || '')}">${esc(t('rev.queueRemove'))}</button>
                </div>
                ${a.quote ? `<div class="rev-quote">«${esc(a.quote)}»</div>` : ''}
                <div class="rev-advice">→ ${esc(a.advice || '')}</div>
            </div>`).join('')).join('');
        return phaseSection(t('rev.queueHeading', { n: total }), `<div class="cfg-hint">${esc(t('rev.queueHint'))}</div><div>${rows}</div>`);
    }

    async function removeQueued(off) {
        off.disabled = true;
        try {
            await api(`/api/projects/${P}/advice/remove`, {
                method: 'POST',
                body: { chunk: Number(off.dataset.chunk), key: off.dataset.key || undefined },
            });
            toast(t('rev.queueRemoved', { chunk: Number(off.dataset.chunk) + 1 }), 'ok');
            refreshGrid();
            refreshTabCounts();
        } catch (err) {
            off.disabled = false;
            cardError(err);
        }
    }

    /** An instruction of one's own, queued like an accepted finding. */
    function ownAdviceHtml() {
        return `<details class="usage-details ph-sec ph-advice" id="man-box" ${document.getElementById('man-box')?.open ? 'open' : ''}>
            <summary>${esc(t('man.heading'))}</summary>
            <div class="cfg-hint">${esc(t('man.hint'))}</div>
            <div class="man-form">
                <textarea id="man-advice" data-keep rows="3" placeholder="${esc(t('man.advice'))}"></textarea>
                <input id="man-quote" data-keep type="text" placeholder="${esc(t('man.quote'))}">
                <div class="man-row">
                    <input id="man-chunks" data-keep type="text" placeholder="${esc(t('man.chunks'))}">
                    <input id="man-search" data-keep type="text" placeholder="${esc(t('man.search'))}">
                    <select id="man-where" data-keep>
                        <option value="translation">${esc(t('man.where.translation'))}</option>
                        <option value="original">${esc(t('man.where.original'))}</option>
                    </select>
                </div>
                <div class="man-row">
                    <button id="man-preview">${esc(t('man.preview'))}</button>
                    <button id="man-add" class="primary">${esc(t('man.add'))}</button>
                    <span id="man-result" class="cfg-hint"></span>
                </div>
            </div>
        </details>`;
    }

    async function ownAdvice(btn, preview) {
        const val = id => cardEl.querySelector('#' + id)?.value || '';
        const body = { advice: val('man-advice'), quote: val('man-quote'), chunks: val('man-chunks'), search: val('man-search'), where: val('man-where'), preview };
        const chunkList = list => list.map(i => i + 1).join(', ');
        const showReach = (res) => {
            const parts = [res.chunks.length
                ? t('man.found', { n: res.chunks.length, list: chunkList(res.chunks.slice(0, 40)) + (res.chunks.length > 40 ? '…' : '') })
                : t('man.none')];
            if (res.untranslated?.length) parts.push(t('man.untranslated', { list: chunkList(res.untranslated.slice(0, 20)) }));
            const out = cardEl.querySelector('#man-result');
            if (out) out.textContent = parts.join(' · ');
        };
        btn.disabled = true;
        try {
            const res = await api(`/api/projects/${P}/advice/add`, { method: 'POST', body });
            showReach(res);
            if (!res.preview) {
                toast(t('man.added', { n: res.chunks.length }), 'ok');
                cardEl.querySelector('#man-advice').value = '';
                cardEl.querySelector('#man-quote').value = '';
                refreshGrid();
            }
        } catch (err) {
            cardError(err);
        }
        btn.disabled = false;
    }

    // --- everything, from the book's state ---

    function drawAll() {
        const rec = recommend(summary);
        // Not while a stage runs: re-aiming the card under a person's hand is
        // what the previous behaviour was guarding against.
        if ((!phaseChosen || !selectedPhase) && !running) selectedPhase = rec.phase;
        // Before the project exists there is nothing to choose but the project.
        if (!summary?.total) selectedPhase = 'book';
        drawStatus();
        drawSteps();
        drawGrid();
        drawCard();
        fitLog();
    }

    let refreshTimer = null;
    function refreshGrid() {
        if (refreshTimer) return;
        refreshTimer = setTimeout(async () => {
            refreshTimer = null;
            try {
                summary = await api(`/api/projects/${P}/summary`);
            } catch { summary = null; }
            drawAll();
        }, 300);
    }

    function setRunning(v) {
        running = v;
        if (!v) activeChunk = null;
        drawStatus();
        drawSteps();
        drawCard();
    }

    // Initial load: summary, the chat's state, the job's backlog.
    try { summary = await api(`/api/projects/${P}/summary`); } catch { summary = null; }
    await chatRoute.load();
    drawAll();
    // A book not created yet is offered the mode its surroundings suit: a chat
    // when there is an agent to carry it, chunk by chunk otherwise. Asking it
    // takes a few seconds; the page does not wait for it, and a mode the
    // person has picked meanwhile is theirs.
    if (!summary?.total) {
        chatRoute.loadDelivery().then(() => {
            const agent = chatRoute.agentInstalled();
            if (agent === null || modeTouched || summary?.total) return;
            chatRoute.setMode(agent ? 'chat' : 'chunks');
            drawAll();
        });
    } else {
        // The tabs serve the large model's calls in either mode.
        chatRoute.loadDelivery();
    }

    try {
        const job = await api(`/api/projects/${P}/job`);
        if (job.fromFile && job.log.length > 0) appendLog(t('mon.logRestored'));
        for (const line of job.log) appendLog(line);
        chatRoute.adoptJob(job);
        setRunning(job.running);
    } catch { setRunning(false); }

    /**
     * A run has ended, however that was heard; once a run. Without its exit
     * code nothing carries on after it: what it did is only shown.
     */
    async function jobEnded(code) {
        if (!running) return;
        setRunning(false);
        if (code !== null) appendLog(t('mon.processFinished', { code }));
        refreshGrid();
        refreshTabCounts();
        if (isChat()) chatRoute.onJobEnd(code);
        else { await chatRoute.load(); drawCard(); }
    }

    // The end of a run comes as one event in the stream, and an event sent
    // while the stream is down is lost. So the server is also asked, now and
    // then, while a run started here is going, and whenever the tab is looked at.
    async function checkJob() {
        let job;
        try { job = await api(`/api/projects/${P}/job`); } catch { return; }
        if (!job.running) jobEnded(job.exitCode ?? null);
    }
    let jobPoll = null;
    function watchJob() {
        setRunning(true);
        refreshGrid();
        clearInterval(jobPoll);
        jobPoll = setInterval(() => {
            if (!running) { clearInterval(jobPoll); jobPoll = null; return; }
            checkJob();
        }, 4000);
    }
    const onVisible = async () => {
        if (document.visibilityState !== 'visible') return;
        if (running) { checkJob(); return; }
        // Something may have changed behind the page's back: a command run
        // from a terminal writes the chat's files with no event about them.
        refreshGrid();
        await chatRoute.load();
        drawCard();
    };
    document.addEventListener('visibilitychange', onVisible);

    // Live events
    const es = new EventSource(`/api/projects/${P}/events`);
    es.addEventListener('log', (e) => appendLog(JSON.parse(e.data)));
    es.addEventListener('state', () => {
        refreshGrid();
        if (isChat() && running) chatRoute.onStateChange();
    });
    es.addEventListener('job', (e) => {
        const j = JSON.parse(e.data);
        if (j.running) { if (!running) watchJob(); return; }
        // No exit code: the stream has just connected again and says only that
        // nothing runs. A run thought to be going ended while it was down.
        jobEnded(j.exitCode ?? null);
    });

    setCleanup(() => {
        es.close();
        clearInterval(jobPoll);
        window.removeEventListener('resize', fitLog);
        document.removeEventListener('visibilitychange', onVisible);
    });
}
