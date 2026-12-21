/* The monitor: a book's pipeline, chunk map, findings and log. */

import { app, esc, roundPrefix, findingQuote, glossaryEditText, api, toast, statusLabel, STAGE_BOOK_CALL, stageLabel, fmtNum, usagePanelHtml, setCrumbs, crumbHome, helpLink } from '../ui/core.js';
import { setCleanup } from '../ui/router.js';
import { manualCallBox, wireBookCalls } from '../ui/bookcall.js';
import { CHAT_STAGES, chatJobStep, undecidedFindings, createChatRoute } from '../ui/chat-route.js';
import { t } from '../i18n.js';

export async function renderMonitor(prefix) {
    setCrumbs(`${crumbHome()} / ${esc(prefix)} / ${esc(t('mon.heading'))}`);

    // The active model is chosen in Settings; the monitor only displays it.
    let activeProvider = 'local';
    try { activeProvider = (await api('/api/config')).activeProvider || 'local'; } catch { /* keep default */ }
    // Show the same friendly label as the settings card (provider → config group).
    const providerGroup = { local: 'logic_model', google: 'google_model', groq: 'groq_model' };
    const activeProviderLabel = t('cfg.group.' + (providerGroup[activeProvider] || 'logic_model'));

    app.innerHTML = `
        <div class="mon-head">
            <h2>${esc(t('mon.heading'))}: ${esc(prefix)}</h2>
            <span id="m-status" class="badge"></span>
            <!-- How this book is translated. Both ways write the same chunks,
                 glossary and passport, so the switch can be made at any point. -->
            <span id="m-mode" class="mode-switch" title="${esc(t('chat.modeTitle'))}">
                <button data-mode="chat">${esc(t('chat.modeChat'))}</button>
                <button data-mode="chunks">${esc(t('chat.modeChunks'))}</button>
            </span>
            <span class="spacer"></span>
            <a class="btn" href="#/glossary/${encodeURIComponent(prefix)}">${esc(t('dash.glossary'))}</a>
            <a class="btn" href="#/passport/${encodeURIComponent(prefix)}">${esc(t('dash.passport'))}</a>
            <a class="btn" href="#/history/${encodeURIComponent(prefix)}">${esc(t('hist.link'))}</a>
            <span id="m-help">${helpLink('monitor')}</span>
            <a id="m-download" class="btn" href="/api/projects/${encodeURIComponent(prefix)}/output">${esc(t('dash.download'))}</a>
            <a class="btn" href="#/book/${encodeURIComponent(prefix)}">${esc(t('mon.book'))}</a>
        </div>
        <div class="card pipe-card">
            <div class="pipe-top">
                <div id="m-steps" class="pipe-steps"></div>
                <button id="m-reset" class="btn danger pipe-reset" title="${esc(t('mon.resetStage1Title'))}">${esc(t('mon.resetStage1'))}</button>
            </div>
            <div class="pipe-actions">
                <div id="m-hint" class="pipe-hint" hidden></div>
                <span class="spacer"></span>
                <button id="m-start" class="primary">${esc(t('mon.start'))}</button>
                <!-- The second route, and for many people the only one: a
                     subscription to a frontier model is common, an API key is
                     not. Shown beside Start rather than deduced from a token
                     count, because which door a person can walk through is not
                     something the token count knows. -->
                <button id="m-manual" hidden title="${esc(t('mon.buildPromptTitle'))}">${esc(t('mon.buildPrompt'))}</button>
                <button id="m-stop" class="danger" disabled>${esc(t('mon.stop'))}</button>
            </div>
        </div>
        <div id="m-chat"></div>
        <div class="card params-card">
            <label id="m-lang-wrap" title="${esc(t('mon.langHint'))}">${esc(t('mon.targetLangLabel'))}
                <input id="m-lang" type="text" placeholder="${esc(t('mon.targetLangPlaceholder'))}" style="width:130px">
            </label>
            <label title="${esc(t('mon.langHint'))}">${esc(t('mon.suffixLabel'))}
                <input id="m-suffix" type="text" placeholder="rus" style="width:56px" maxlength="20">
            </label>
            <span class="lang-row-hint">${esc(t('mon.langHint'))}</span>
            <span class="spacer"></span>
            <span class="mon-model" id="m-model">${esc(t('mon.modelLabel'))}:
                <strong>${esc(activeProviderLabel)}</strong>
                <a href="#/settings" class="cfg-hint">(${esc(t('mon.modelInSettings'))})</a>
            </span>
        </div>
        <div class="monitor-grid">
            <div>
                <!-- Grouped by the step that made the mark, named as the roadmap
                     names it. As one line it put "refused by filter" (the cell's
                     colour, from Translation) beside "refused by the content
                     filter" (a corner, from Extraction), and a reader who knew a
                     chunk had been refused took the wrong one of the two. The
                     groups also show the rule the corners follow: the top two
                     belong to Extraction, the bottom two to what came after. -->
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
                <div id="m-own-advice"></div>
                <div id="m-review"></div>
                <details class="usage-details" open>
                    <summary>${esc(t('usage.heading'))}</summary>
                    <div id="m-usage"></div>
                </details>
            </div>
            <div>
                <div id="m-log" class="log-pane"></div>
            </div>
        </div>
    `;

    const grid = document.getElementById('m-grid');
    const reviewEl = document.getElementById('m-review');
    const usageEl = document.getElementById('m-usage');
    const logPane = document.getElementById('m-log');
    const statusEl = document.getElementById('m-status');
    const startBtn = document.getElementById('m-start');
    const manualBtn = document.getElementById('m-manual');
    const stopBtn = document.getElementById('m-stop');
    const stepsEl = document.getElementById('m-steps');
    const hintEl = document.getElementById('m-hint');
    const langInput = document.getElementById('m-lang');
    const suffixInput = document.getElementById('m-suffix');
    const modeEl = document.getElementById('m-mode');

    const chatRoute = createChatRoute(prefix, {
        el: document.getElementById('m-chat'),
        summary: () => summary,
        selected: () => selectedStage,
        appendSeparator: (text) => appendSeparator(text),
        langInput, suffixInput,
        onChange: () => applyRecommendation(),
        onJobStarted: () => watchJob(),
    });
    const isChat = () => chatRoute.mode() === 'chat';

    // Size the console to the window. In two columns the console's column is
    // sticky under the header, so it is sized to fill the window from there
    // down to just above the footer — whatever stands above the grid. It used
    // to be sized from where the grid starts on the page, which held while the
    // roadmap was all that stood above it; the chat card is taller and changes
    // height as it loads, and the console came out at its 320 px floor, or
    // longer than the window, and changed with every redraw of the card.
    // In one column nothing sticks, and the console ends above the footer.
    const footerEl = document.querySelector('footer');
    const gridWrap = document.querySelector('.monitor-grid');
    const STICKY_TOP = 56; // .monitor-grid > div:last-child { top }
    function fitLog() {
        const reserved = (footerEl?.offsetHeight || 0) + 20 /* main bottom padding */;
        const sticky = getComputedStyle(gridWrap.lastElementChild).position === 'sticky';
        const top = sticky ? STICKY_TOP : gridWrap.getBoundingClientRect().top + window.scrollY;
        logPane.style.height = Math.max(320, window.innerHeight - top - reserved) + 'px';
    }
    window.addEventListener('resize', fitLog);

    // Language is fixed when the project is created (at extraction). For an existing
    // project show its saved values, disabled; editable only before extraction.
    let suffixTouched = false;
    suffixInput.addEventListener('input', () => { suffixTouched = true; });
    langInput.addEventListener('input', () => {
        if (suffixTouched) return;
        // Best-effort auto-suffix from ASCII letters of the language name.
        const ascii = langInput.value.toLowerCase().replace(/[^a-z]/g, '').slice(0, 3);
        if (ascii) suffixInput.value = ascii;
    });

    // Reflect whether the project already exists: once created, the language is
    // locked in and the inputs become read-only with the saved values.
    function syncLangControls() {
        const created = !!summary && summary.total > 0;
        langInput.disabled = created;
        suffixInput.disabled = created;
        if (created) {
            langInput.value = summary.metadata?.targetLanguage || '';
            suffixInput.value = summary.metadata?.langSuffix || '';
        }
    }

    let activeChunk = null; // 0-based index parsed from the log
    let running = false;
    // Start follows the recommendation until the person picks a step themselves.
    // It used to follow it once, on load, and then hold — but findings are
    // accepted on this very page, so the line would start saying "run
    // Translation" while the button still pointed at whatever it pointed at
    // before, with nothing on screen admitting the two disagreed.
    let stageChosen = false;
    let selectedStage = '1'; // which runnable step of the roadmap Start will launch

    // Where is the project in the pipeline? Drives the recommended next stage.
    function recommend(s) {
        if (isChat()) return chatRoute.recommend(s);
        if (!s || s.total === 0)
            return { stage: '1', text: t('rec.notCreated') };
        // A glossary made another way — in one chat, from the whole book — is
        // what extraction would have produced; the step is not owed then.
        if (s.extracted < s.total && !s.glossaryCount)
            return { stage: '1', text: t('rec.stage1Incomplete', { done: s.extracted, total: s.total }) };
        const done = s.statuses.success + s.statuses.best_effort;
        // Advice accepted from the review is work the person has already agreed
        // to, waiting on a run that applies it. It has to be said before "the
        // book is translated, go and export it" — that sentence used to arrive
        // at exactly the moment the answer was "run Translation again", which is
        // what sent at least one reader off to make every fix by hand.
        const queued = (s.adviceQueue || []).reduce((n, q) => n + q.items.length, 0);
        if (queued)
            return { stage: '2', text: t('rec.adviceQueued', { n: queued }) };
        // What is next is a person's decision, not a run: nothing for Start to
        // aim at. Export stays a click away on the roadmap.
        if (done >= s.total && undecidedFindings(s))
            return { stage: null, findings: true, text: t('rec.findingsOpen', { n: undecidedFindings(s) }) };
        if (done >= s.total)
            return { stage: 'export', text: t('rec.allDone') };
        if (!s.glossaryCount)
            return { stage: '2', text: t('rec.glossaryEmpty') };
        // The passport decides what a single chunk cannot: who narrates, whether
        // the reader is addressed formally, which gendered forms to use. Without
        // one those are re-decided per chunk, which is a coin flip — measured 35
        // masculine against 36 feminine for one female narrator.
        //
        // Only before translation starts. Arriving halfway, a passport makes the
        // second half consistent and the first half different from it, and the
        // seam is worse than the drift. And only with a glossary in hand: the
        // passport draws its candidate cast from it, and on two of four measured
        // books the other source alone found nobody at all.
        if (needsPassport(s) && done === 0)
            return { stage: 'passport', text: t('rec.noPassport') };
        return { stage: '2', text: t('rec.canTranslate', { glossary: s.glossaryCount }) };
    }

    // A passport is expected only where one could exist: it is built by a single
    // call to the large model, and with that switched off the step is not
    // available to take.
    function needsPassport(s) {
        if (!s || s.bookModel?.enabled === false) return false;
        return !s.passport || !!s.passport.broken;
    }

    // Returns a warning string if the chosen stage breaks the recommended order
    // (extraction → review glossary → translation), or null if it's safe.
    function preflight(stage, s) {
        // Rebuilding a passport replaces narration, the cast, their dossiers and
        // the map — everything the editor invites you to correct. The stage keeps
        // a backup, but a call is spent either way, so the question is worth
        // asking before it is.
        if (stage === 'passport') {
            return s?.passport?.edited ? t('pre.passportEdited') : null;
        }
        if (stage !== '2') return null;
        if (!s || s.total === 0)
            return t('pre.notCreated');
        if (s.extracted < s.total && !s.glossaryCount)
            return t('pre.stage1Incomplete', { done: s.extracted, total: s.total });
        if (!s.glossaryCount)
            return t('pre.glossaryEmpty');
        // Not on a resumed book: it is already being translated without one, the
        // choice was made, and a dialog on every restart is nagging rather than
        // warning.
        const started = s.statuses.success + s.statuses.best_effort;
        if (needsPassport(s) && started === 0)
            return t('pre.noPassport');
        // The glossary answering one question twice. Warned, never blocked: on a
        // suffixing language most groups are a singular beside its plural and
        // perfectly fine, and the code cannot tell which is which in a language
        // nobody told it about. Same reason it is only shown before the first
        // chunk — a book already half translated has lived with the answer.
        if (s.glossaryForms?.groups && started === 0) {
            const worst = s.glossaryForms.top?.[0];
            return t('pre.glossaryForms', {
                n: s.glossaryForms.groups,
                example: worst ? worst.entries.map(e => `${e.original} → ${e.translation}`).join('  /  ') : '',
            });
        }
        return null;
    }

    // Pipeline roadmap: extraction → glossary review → translation → export.
    // Clicking a runnable step selects what Start will launch; the glossary is
    // a human step (review the terms), so it has no data-stage and no selection.
    function drawSteps() {
        const s = summary;
        const total = s?.total || 0;
        const done = s ? s.statuses.success + s.statuses.best_effort : 0;
        const rec = recommend(s).stage;
        // Whole-book steps exist only if there is a large model to run them.
        // Showing them switched off would be worse than not showing them: they
        // would look like stages the project has failed to complete.
        const withBook = s?.bookModel ? s.bookModel.enabled !== false : true;
        const steps = [
            // `spine` marks what a translated book cannot exist without. The rest
            // make it better and can be skipped, and seven identical circles gave
            // no way to tell which was which — a person reading them saw seven
            // obligations.
            { stage: '1', spine: !(s?.glossaryCount && s.extracted < total), name: t('mon.stepExtract'), sub: total ? `${s.extracted}/${total}` : '—', done: total > 0 && s.extracted >= total },
            { stage: null, spine: true, name: t('mon.stepGlossary'), sub: s?.glossaryCount ? t('mon.stepTermsCount', { n: s.glossaryCount }) : '—', done: !!s?.glossaryCount },
            // The review is optional but sits before translation on purpose: its
            // whole value is fixing the cheat sheet before it has been used on
            // 150 chunks.
            { stage: 'glossary', name: t('mon.stepReview'),
              sub: s?.glossaryReview ? (s.glossaryReview.broken ? t('mon.reviewBroken')
                    : roundPrefix(s.glossaryReview.round) + (s.glossaryReview.score != null
                        ? t('mon.reviewSubScore', { n: s.glossaryReview.findings, score: s.glossaryReview.score })
                        : t('mon.reviewSub', { n: s.glossaryReview.findings }))) : '—',
              done: !!(s?.glossaryReview && !s.glossaryReview.broken) },
            { stage: 'passport', name: t('mon.stepPassport'),
              sub: s?.passport ? (s.passport.broken ? t('mon.passportBroken')
                    : t('mon.passportSub', { n: s.passport.characters, person: t('mon.person.' + (s.passport.person || 'unknown')) }))
                  : '—',
              done: !!(s?.passport && !s.passport.broken) },
            { stage: '2', spine: true, name: t('mon.stepTranslate'), sub: total ? `${done}/${total}` : '—', done: total > 0 && done >= total },
            // After translation, because it reads the finished text. The count
            // shown is what is still open, not what was returned: a finding acted
            // on disappears by itself when its quote is no longer in the book.
            { stage: 'review', name: t('mon.stepAssess'),
              sub: s?.translationReview ? (s.translationReview.broken ? t('mon.assessBroken')
                    : roundPrefix(s.translationReview.round) + t('mon.assessSub', { n: s.translationReview.open.length, score: s.translationReview.score ?? '—' })) : '—',
              done: !!(s?.translationReview && !s.translationReview.broken) },
            // Was permanently unfinished, which read as "you are never done". The
            // file on disk is the state, and whether the translation has moved
            // since it was written is the part worth saying.
            { stage: 'export', spine: true, name: t('mon.stepExport'),
              sub: s?.exported ? (s.exported.stale ? t('mon.exportStale') : t('mon.exportFresh')) : '—',
              done: !!(s?.exported && !s.exported.stale) },
        ].filter(st => withBook || !['passport', 'glossary', 'review'].includes(st.stage));
        const shown = isChat() ? chatRoute.steps(s, steps) : steps;
        const runningStep = chatJobStep(summary?.runningStage) || summary?.runningStage;
        stepsEl.innerHTML = shown.map((st, i) => {
            const active = !!(runningStep && st.stage === runningStep);
            const cls = ['pipe-step',
                st.done ? 'done' : '',
                st.spine ? 'spine' : 'optional',
                active ? 'now' : '',
                st.stage ? 'clickable' : '',
                st.stage && st.stage === selectedStage ? 'sel' : '',
            ].filter(Boolean).join(' ');
            const title = active ? t('mon.stepRunning', { base: st.name })
                : st.stage === rec ? t('mon.recommendedTag', { base: st.name })
                : st.spine ? st.name : t('mon.stepOptional', { base: st.name });
            const star = st.stage === rec && !active ? ' <span class="pipe-star">★</span>' : '';
            const line = i < shown.length - 1 ? `<div class="pipe-line ${st.done ? 'done' : ''}"></div>` : '';
            return `<div class="${cls}" ${st.stage ? `data-stage="${st.stage}"` : ''} title="${esc(title)}">
                <span class="pipe-dot">${active ? '' : st.done ? '✓' : ''}</span>
                <span class="pipe-name">${esc(st.name)}${star}</span>
                <span class="pipe-sub">${esc(st.sub)}</span>
            </div>${line}`;
        }).join('');

        // The button says which step it will run. Without the name it was the one
        // control on the screen that could not be checked before pressing it —
        // the roadmap showed the selection, but only to somebody who knew to look.
        startBtn.textContent = t('mon.start', { stage: stageLabel(selectedStage) });
        startBtn.hidden = !selectedStage;
    }

    stepsEl.addEventListener('click', (e) => {
        const step = e.target.closest('.pipe-step[data-stage]');
        if (!step) return;
        selectedStage = step.dataset.stage;
        stageChosen = true; // explicit user choice — stop following the recommendation
        drawSteps();
        syncManual();
        chatRoute.draw();
    });

    /** Whether a step belongs to the roadmap of the mode on screen. */
    function validStage(stage) {
        return isChat() ? (CHAT_STAGES.has(stage) || stage === 'review' || stage === 'export') : !CHAT_STAGES.has(stage);
    }

    function drawMode() {
        const m = chatRoute.mode();
        modeEl.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
        document.getElementById('m-reset').hidden = m === 'chat';
        document.getElementById('m-legend-extract').hidden = m === 'chat';
        // The main model translates chunk by chunk; in a chat agy or the
        // person's console does, and the review uses the large model.
        document.getElementById('m-model').hidden = m === 'chat';
        const hint = t(m === 'chat' ? 'chat.langHint' : 'mon.langHint');
        document.querySelector('.lang-row-hint').textContent = hint;
        document.getElementById('m-lang-wrap').title = hint;
        // The chat route has its own article: the monitor's describes the
        // chunk-by-chunk steps this mode does not show.
        document.getElementById('m-help').innerHTML = helpLink(m === 'chat' ? 'chat' : 'monitor');
    }

    modeEl.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-mode]');
        if (!b || b.dataset.mode === chatRoute.mode()) return;
        // A book not created yet has nothing to record the mode in: the step
        // that creates it does.
        if (summary?.total) {
            try { await api(`/api/projects/${encodeURIComponent(prefix)}/mode`, { method: 'POST', body: { mode: b.dataset.mode } }); }
            catch (err) { toast(err.message, 'error'); return; }
        }
        chatRoute.setMode(b.dataset.mode);
        stageChosen = false;
        drawMode();
        drawGrid();
        applyRecommendation();
        chatRoute.draw();
        if (isChat()) chatRoute.loadDelivery();
    });

    function applyRecommendation() {
        const rec = recommend(summary);
        const before = selectedStage;
        // Not while a stage runs: the button is disabled anyway, and re-aiming it
        // under a person's hand is what the previous behaviour was guarding against.
        if ((!stageChosen || !validStage(selectedStage)) && !running) selectedStage = rec.stage;
        drawSteps();
        syncManual();
        hintEl.hidden = false;
        hintEl.textContent = t('mon.recommendPrefix', { text: rec.text });
        if (rec.findings) {
            const go = document.createElement('button');
            go.className = 'btn-inline';
            go.textContent = t('rec.toFindings');
            go.addEventListener('click', () => reviewEl.scrollIntoView({ behavior: 'smooth', block: 'start' }));
            hintEl.append(' ', go);
        }
        if (rec.passport) {
            const go = document.createElement('a');
            go.className = 'btn btn-inline';
            go.href = `#/passport/${encodeURIComponent(prefix)}`;
            go.textContent = t('chat.toPassport');
            hintEl.append(' ', go);
        }
        syncLangControls();
        fitLog();
        if (selectedStage !== before) chatRoute.draw();
    }

    function setRunning(v) {
        running = v;
        startBtn.disabled = v;
        stopBtn.disabled = !v;
        statusEl.textContent = v ? t('mon.running') : t('mon.stopped');
        statusEl.className = `badge ${v ? 'b-running' : ''}`;
        if (!v) { activeChunk = null; }
    }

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

    let summary = null;
    function drawUsage() {
        usageEl.innerHTML = usagePanelHtml(summary?.metadata?.usage);
    }
    function updateDownload() {
        const dl = document.getElementById('m-download');
        if (!dl) return;
        // Download = assemble the book; pointless until at least one chunk is done.
        const done = summary ? summary.statuses.success + summary.statuses.best_effort : 0;
        const enabled = done > 0;
        dl.classList.toggle('disabled', !enabled);
        dl.title = enabled ? '' : t('mon.downloadDisabled');
    }
    function drawGrid() {
        drawUsage();
        updateDownload();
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
                + '\n' + t('mon.chunkTerms', { value: termsValue })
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
            // Shown only below 10, it means something again.
            //
            // The tint follows the same reasoning. It is an inline background and
            // beats the status class, which is right while it says something and
            // noise while it does not; a cell that earns its plain status colour
            // is easier to read than 274 shades of the same green. A chunk the
            // content filter refused keeps the 10 it earned before anyone
            // objected to it, and painting that would make it look finished.
            const scored = c.score != null && c.score < 10 && c.status !== 'blocked';
            const scoreHtml = scored
                ? `<span class="cell-score">${Math.round(c.score * 10) / 10}</span>`
                : '';
            const corners = (c.fixed ? '<span class="c-fixed"></span>' : '')
                + (c.disputed ? '<span class="c-disputed"></span>' : '');
            // In a chat no chunk is extracted on its own, and the corner would
            // mark every one of them.
            return `<a class="chunk-cell s-${c.status} ${c.extracted || isChat() ? '' : 'no-terms'} ${c.blocked ? 'blocked' : ''} ${c.advice ? 'advice' : ''} ${c.i === activeChunk && running ? 'active' : ''}"
                ${scored ? `style="${cellTint(c.score)}"` : ''}
                href="#/chunk/${encodeURIComponent(prefix)}/${c.i}" title="${esc(title)}">${c.i + 1}${scoreHtml}${corners}</a>`;
        }).join('');
        drawReview();
    }

    /**
     * The whole-book review: its verdict, and the findings still open.
     *
     * Each finding is a decision, not a notification. A chunk-scoped one can be
     * taken — its advice is queued on the chunk and the next translation run fixes
     * that chunk with it — or dismissed. A glossary or passport one names
     * something no chunk can repair, so it offers a way to the page where it can
     * be, and dismissal.
     */
    /**
     * Running the whole-book review somewhere else.
     *
     * Offered whenever there is a translation, not only when the automatic route
     * is blocked: the same box is the only way to send the original along, which
     * no free tier will carry and which turns the pass from "is this good
     * Russian" into "does this say what the book said".
     */
    // Which whole-book call the box on this page is for. It follows what the API
    // route last refused, because that is the moment a person needs it; the
    // translation review is the default, being the one the API cannot do at any
    // size in its bilingual form.
    let manualKind = 'translation';
    let manualOpen = false;

    /** Keep the manual route pointed at whatever step is selected. */
    function syncManual() {
        const kind = STAGE_BOOK_CALL[selectedStage];
        if (kind && kind !== manualKind) { manualKind = kind; drawReview(); }
        // A chat step's manual way is a tab of its card.
        if (manualBtn) manualBtn.hidden = !kind;
    }

    function manualRunBox() {
        // Each call needs its own thing to exist first, and they are not the same
        // thing: the passport reads the source, the glossary review reads the
        // glossary, and only the review of the translation needs a translation.
        // Gating all three on the last of those hid the box on exactly the
        // projects where the other two are what you want.
        const ready = {
            translation: (summary?.statuses.success || 0) + (summary?.statuses.best_effort || 0) > 0,
            glossary: !!summary?.glossaryCount,
            passport: (summary?.total || 0) > 0,
        };
        if (!ready[manualKind]) return '';
        return manualCallBox(manualKind, { variants: manualKind === 'translation', open: manualOpen });
    }

    /**
     * What the next translation run will act on, as a list that can be emptied.
     *
     * Drawn from the queue itself rather than from the review, and drawn even
     * when there is no review at all: advice outlives the findings it came from,
     * and a second review leaves the first one's advice on the chunks with
     * nothing on screen pointing at it. Before this, a counter said "8 queued"
     * and the eight were nowhere — the corners were marked, the next run would
     * act on them, and there was no way back out.
     */
    function queueBox() {
        const queue = summary?.adviceQueue || [];
        const total = queue.reduce((n, q) => n + q.items.length, 0);
        if (!total) return '';
        const wasOpen = document.getElementById('rev-queue')?.open ?? false;
        const rows = queue.map(q => q.items.map(a => `
            <div class="rev-item">
                <div class="rev-head">
                    <a class="btn" href="#/chunk/${encodeURIComponent(prefix)}/${q.chunk}">${q.chunk + 1}</a>
                    <span class="rev-issue">${esc(a.issue === 'manual' ? t('rev.manualIssue') : (a.issue || ''))}</span>
                    ${a.term ? `<span class="rev-term">${esc(t('rev.term', { term: a.term }))}</span>` : ''}
                    <span class="spacer"></span>
                    <button data-queue="remove" data-chunk="${q.chunk}" data-key="${esc(a.key || '')}">${esc(t('rev.queueRemove'))}</button>
                </div>
                ${a.quote ? `<div class="rev-quote">«${esc(a.quote)}»</div>` : ''}
                <div class="rev-advice">→ ${esc(a.advice || '')}</div>
            </div>`).join('')).join('');
        return `<details id="rev-queue" class="usage-details" ${wasOpen ? 'open' : ''}>
            <summary>${esc(t('rev.queueHeading', { n: total }))}</summary>
            <div class="cfg-hint">${esc(t('rev.queueHint'))}</div>
            <div>${rows}</div>
        </details>`;
    }

    /**
     * Draw the review block again, carrying the manual box over as it is. It
     * is redrawn whenever the book's state is read again — on every write of
     * it, and on coming back to the tab, which is just what carrying a prompt
     * to a web console and its answer back is — and drawn anew the box was
     * folded, with the built prompt and a pasted answer gone.
     */
    function drawReview() {
        const kept = reviewEl.querySelector('.bookcall');
        drawReviewBody();
        const box = reviewEl.querySelector('.bookcall');
        if (!box) return;
        if (kept && kept !== box && kept.dataset.kind === box.dataset.kind) box.replaceWith(kept);
        // Asked to open (the manual button, a call too big for the API): once.
        if (manualOpen) reviewEl.querySelector('.bookcall').open = true;
        manualOpen = false;
    }

    function drawReviewBody() {
        if (!summary) { reviewEl.innerHTML = ''; return; }
        const r = summary.translationReview;
        if (!r || r.broken) { reviewEl.innerHTML = queueBox() + manualRunBox(); wireBookCalls(prefix, refreshGrid); return; }

        const queued = (summary.adviceQueue || []).reduce((n, q) => n + q.items.length, 0);
        // An accepted finding leaves the list: it is in the queue above, with
        // its own way back out, and showing it twice only made the list longer.
        // It stays a finding until the fix is made and its quote is gone, so
        // taking it out of the queue brings it back here.
        const waiting = r.open.filter(f => !f.queued);
        const verdict = [
            r.round ? t('rev.round', { n: r.round }) : null,
            r.score != null ? t('rev.score', { score: r.score }) : null,
            t('rev.counts', { open: waiting.length, done: r.done, hidden: r.hidden }),
            queued ? t('rev.queued', { n: queued }) : null,
        ].filter(Boolean).join(' · ');

        const where = { glossary: `#/glossary/${encodeURIComponent(prefix)}`, passport: `#/passport/${encodeURIComponent(prefix)}` };
        // Where the model ranked the finding — it lists them worst first — while
        // the list itself stays in book order. A review saved before ranks were
        // kept still has its findings in that order, so every one has a place.
        const rankBadge = f => (f.rank && r.total)
            ? `<span class="rev-rank" title="${esc(t('rev.rankTitle', { n: f.rank, total: r.total }))}">${f.rank}/${r.total}</span>` : '';
        // A rule under the last finding of each chunk, so a block of findings on
        // one chunk reads as a block. The list is already ordered by chunk.
        const lastOfChunk = new Set();
        waiting.forEach((f, i) => { if (waiting[i + 1]?.chunk !== f.chunk) lastOfChunk.add(f.key); });
        const rows = waiting.map(f => {
            // Anything carrying advice can be queued on its chunk, whatever scope
            // the model filed it under — it gets that wrong, and a misrouted
            // finding should be one click from useful rather than a dead end. The
            // link to the page it names stays alongside for the ones that really
            // do belong there.
            const transfer = f.glossaryEdits?.length && !f.sent ? 'toGlossary'
                : f.scope === 'passport' && (f.note || f.advice) ? 'toPassport' : null;
            const act = [
                f.advice ? `<button class="primary" data-rev="accept" data-key="${esc(f.key)}">${esc(t('rev.accept'))}</button>` : '',
                // What the finding proposes for the glossary or the passport is
                // carried there in one click, as a proposal: it is accepted or
                // rejected on that page, with the rest. Where there is nothing to
                // carry — or it has been carried — the page is a link away.
                transfer
                    ? `<button class="primary" data-rev="${transfer}" data-key="${esc(f.key)}" title="${esc(t('rev.' + transfer + 'Title'))}">${esc(t('rev.' + transfer))}</button>`
                    : f.scope !== 'chunk' ? `<a class="btn" href="${where[f.scope]}">${esc(t('rev.goTo.' + f.scope))}</a>` : '',
                // Fixing the glossary changes nothing already translated, so the
                // finding also offers the work that would: the chunks using the
                // term. The count is on the button because it is the bill.
                f.affects ? `<button data-rev="queueTerm" data-key="${esc(f.key)}">${esc(t('rev.queueTerm', { n: f.affects }))}</button>` : '',
                // Dealt with, as opposed to wrong. A glossary or passport finding
                // has no other way to close: what it asks for never shows up in
                // the text it quoted.
                `<button data-rev="handled" data-key="${esc(f.key)}">${esc(t('rev.handled'))}</button>`,
            ].filter(Boolean).join(' ');
            return `<div class="rev-item${lastOfChunk.has(f.key) ? ' rev-chunk-end' : ''}">
                <div class="rev-head">
                    <span class="badge b-${f.scope === 'chunk' ? 'best_effort' : 'disputed'}">${esc(t('rev.scope.' + f.scope))}</span>
                    <a class="btn" href="#/chunk/${encodeURIComponent(prefix)}/${f.chunk}?finding=${encodeURIComponent(f.key)}"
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

        // The dismissed ones, foldable and out of the way. Reading its own open
        // state off the page it is about to replace: restoring redraws the block,
        // and a fold that shut itself after every click would make taking back
        // three findings a matter of opening it three times.
        const dismissedOpen = document.getElementById('rev-dismissed')?.open ?? false;
        const dismissedRows = (r.dismissed || []).map(f => `
            <div class="rev-item">
                <div class="rev-head">
                    <span class="badge b-${f.scope === 'chunk' ? 'best_effort' : 'disputed'}">${esc(t('rev.scope.' + f.scope))}</span>
                    <a class="btn" href="#/chunk/${encodeURIComponent(prefix)}/${f.chunk}"
                       title="${esc(t('rev.goToQuote'))}">${f.chunk + 1}</a>
                    ${rankBadge(f)}
                    <span class="rev-issue">${esc(f.issue)}</span>
                    <span class="spacer"></span>
                    <button data-rev="restore" data-key="${esc(f.key)}">${esc(t('rev.restore'))}</button>
                </div>
                <div class="rev-quote">«${esc(f.quote)}»</div>
                <div class="rev-problem">${esc(f.problem)}</div>
            </div>`).join('');
        const dismissedBox = dismissedRows
            ? `<details id="rev-dismissed" class="usage-details rev-dismissed" ${dismissedOpen ? 'open' : ''}>
                <summary>${esc(t('rev.dismissedHeading', { n: r.dismissed.length }))}</summary>
                <div>${dismissedRows}</div>
            </details>`
            : '';

        reviewEl.innerHTML = queueBox() + `<details class="usage-details" ${waiting.length ? 'open' : ''}>
            <summary>${esc(t('rev.heading'))} <span class="cfg-hint">${esc(verdict)}</span></summary>
            ${r.summary ? `<div class="rev-summary">${esc(r.summary)}</div>` : ''}
            ${rows || `<div class="cfg-hint">${esc(t('rev.allHandled'))}</div>`}
            ${dismissedBox}
        </details>` + manualRunBox();
        wireBookCalls(prefix, refreshGrid);
    }

    // --- Advice of one's own, queued like an accepted finding ---
    //
    // Outside the review block on purpose: that block is redrawn on every
    // refresh, which during a run is every few seconds, and a form inside it
    // would lose what was being typed. Drawn once; it reads the summary only
    // when asked to.
    const manualEl = document.getElementById('m-own-advice');
    manualEl.innerHTML = `<details class="usage-details" id="man-box">
        <summary>${esc(t('man.heading'))}</summary>
        <div class="cfg-hint">${esc(t('man.hint'))}</div>
        <div class="man-form">
            <textarea id="man-advice" rows="3" placeholder="${esc(t('man.advice'))}"></textarea>
            <input id="man-quote" type="text" placeholder="${esc(t('man.quote'))}">
            <div class="man-row">
                <input id="man-chunks" type="text" placeholder="${esc(t('man.chunks'))}">
                <input id="man-search" type="text" placeholder="${esc(t('man.search'))}">
                <select id="man-where">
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

    const manualBody = (preview) => ({
        advice: document.getElementById('man-advice').value,
        quote: document.getElementById('man-quote').value,
        chunks: document.getElementById('man-chunks').value,
        search: document.getElementById('man-search').value,
        where: document.getElementById('man-where').value,
        preview,
    });
    const chunkList = list => list.map(i => i + 1).join(', ');
    const showReach = (res) => {
        const parts = [res.chunks.length
            ? t('man.found', { n: res.chunks.length, list: chunkList(res.chunks.slice(0, 40)) + (res.chunks.length > 40 ? '…' : '') })
            : t('man.none')];
        if (res.untranslated?.length) parts.push(t('man.untranslated', { list: chunkList(res.untranslated.slice(0, 20)) }));
        document.getElementById('man-result').textContent = parts.join(' · ');
    };

    document.getElementById('man-preview').addEventListener('click', async () => {
        try { showReach(await api(`/api/projects/${encodeURIComponent(prefix)}/advice/add`, { method: 'POST', body: manualBody(true) })); }
        catch (err) { document.getElementById('man-result').textContent = err.message; }
    });
    document.getElementById('man-add').addEventListener('click', async (e) => {
        e.target.disabled = true;
        try {
            const res = await api(`/api/projects/${encodeURIComponent(prefix)}/advice/add`, { method: 'POST', body: manualBody(false) });
            showReach(res);
            if (!res.preview) {
                toast(t('man.added', { n: res.chunks.length }), 'ok');
                document.getElementById('man-advice').value = '';
                document.getElementById('man-quote').value = '';
                refreshGrid();
            }
        } catch (err) {
            toast(t('common.error', { msg: err.message }), 'error');
        }
        e.target.disabled = false;
    });

    reviewEl.addEventListener('click', async (e) => {
        // Taking something out of the queue goes by chunk, not by finding: the
        // advice may well have outlived the finding that put it there.
        const off = e.target.closest('[data-queue="remove"]');
        if (off) {
            off.disabled = true;
            try {
                await api(`/api/projects/${encodeURIComponent(prefix)}/advice/remove`, {
                    method: 'POST',
                    body: { chunk: Number(off.dataset.chunk), key: off.dataset.key || undefined },
                });
                toast(t('rev.queueRemoved', { chunk: Number(off.dataset.chunk) + 1 }), 'ok');
                refreshGrid();
            } catch (err) {
                off.disabled = false;
                toast(t('common.error', { msg: err.message }), 'error');
            }
            return;
        }

        const btn = e.target.closest('[data-rev]');
        if (!btn) return;
        btn.disabled = true;
        try {
            const res = await api(`/api/projects/${encodeURIComponent(prefix)}/translation-review/decide`,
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
            refreshGrid();
        } catch (err) {
            btn.disabled = false;
            toast(t('common.error', { msg: err.message }), 'error');
        }
    });

    let refreshTimer = null;
    function refreshGrid() {
        if (refreshTimer) return;
        refreshTimer = setTimeout(async () => {
            refreshTimer = null;
            try {
                summary = await api(`/api/projects/${encodeURIComponent(prefix)}/summary`);
            } catch { summary = null; }
            drawGrid();
            applyRecommendation();
        }, 300);
    }

    // Initial load: summary + job backlog
    try { summary = await api(`/api/projects/${encodeURIComponent(prefix)}/summary`); } catch { summary = null; }
    await chatRoute.load();
    drawMode();
    drawGrid();
    applyRecommendation();
    chatRoute.draw();
    if (isChat()) chatRoute.loadDelivery();

    try {
        const job = await api(`/api/projects/${encodeURIComponent(prefix)}/job`);
        if (job.fromFile && job.log.length > 0) appendLog(t('mon.logRestored'));
        for (const line of job.log) appendLog(line);
        chatRoute.adoptJob(job);
        setRunning(job.running);
    } catch { setRunning(false); }

    /**
     * A run has ended, however that was heard; once a run. Without its exit
     * code nothing carries on after it: what it did is only shown.
     */
    function jobEnded(code) {
        if (!running) return;
        setRunning(false);
        if (code !== null) appendLog(t('mon.processFinished', { code }));
        refreshGrid();
        if (isChat()) chatRoute.onJobEnd(code);
    }

    // The end of a run comes as one event in the stream, and an event sent
    // while the stream is down is lost: a tab put to sleep in the background,
    // a dropped tunnel, a restarted server. The page then waited for ever,
    // until F5. So the server is also asked, now and then, while a run started
    // here is going, and whenever the tab is looked at again.
    async function checkJob() {
        let job;
        try { job = await api(`/api/projects/${encodeURIComponent(prefix)}/job`); } catch { return; }
        if (!job.running) jobEnded(job.exitCode ?? null);
    }
    let jobPoll = null;
    function watchJob() {
        setRunning(true);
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
        chatRoute.draw();
    };
    document.addEventListener('visibilitychange', onVisible);

    // Live events
    const es = new EventSource(`/api/projects/${encodeURIComponent(prefix)}/events`);
    es.addEventListener('log', (e) => appendLog(JSON.parse(e.data)));
    es.addEventListener('state', () => {
        refreshGrid();
        if (isChat() && running) chatRoute.onStateChange();
    });
    es.addEventListener('job', (e) => {
        const j = JSON.parse(e.data);
        if (j.running) { setRunning(true); return; }
        // No exit code: the stream has just connected again and says only that
        // nothing runs. A run thought to be going ended while it was down.
        jobEnded(j.exitCode ?? null);
    });

    startBtn.addEventListener('click', async () => {
        const stage = selectedStage;
        if (isChat() && CHAT_STAGES.has(stage)) { await chatRoute.start(stage); return; }

        const warning = preflight(stage, summary);
        if (warning && !confirm(warning)) return;

        // Language is only sent when the project is first created (extraction or a
        // direct translation run both bootstrap a fresh project).
        const body = { prefix, stage };
        if ((stage === '1' || stage === '2') && !(summary && summary.total > 0)) {
            if (langInput.value.trim()) body.lang = langInput.value.trim();
            if (suffixInput.value.trim()) body.suffix = suffixInput.value.trim();
        }

        try {
            // A separator rather than wiping the pane. Wiping assumed the new
            // run would refill it, which holds for a stage that talks. Export
            // says five lines and takes about half a second to say them:
            // measured, the request returns in 43 ms and the first line arrives
            // somewhere past 300, so the pane sat empty long enough to look
            // broken — and the previous run, the one that had something in it,
            // was already gone.
            //
            // Keeping it costs nothing: the pane caps itself at a thousand lines.
            const res = await api('/api/run', { method: 'POST', body });
            // Too big for this provider's per-minute allowance. Not an error and
            // not a dead end: the same call runs from a web console, and the box
            // for it is on this page — so it is opened rather than described.
            if (res && res.tooLarge) {
                manualKind = res.kind;
                manualOpen = true;
                drawReview();
                document.getElementById('m-review')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                toast(t('mon.tooLargeForApi', {
                    stage: stageLabel(stage), tokens: fmtNum(res.tokens), budget: fmtNum(res.budget),
                }), 'error');
                return;
            }
            appendSeparator(t('mon.logRunSeparator', { stage: stageLabel(stage) }));
            toast(t('mon.stageStarted', { stage: stageLabel(stage) }), 'ok');
            watchJob();
        } catch (e) {
            toast(e.message, 'error');
        }
    });

    manualBtn.addEventListener('click', () => {
        manualKind = STAGE_BOOK_CALL[selectedStage] || manualKind;
        manualOpen = true;
        drawReview();
        const box = document.querySelector('#m-review .bookcall');
        box?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        // Straight to building: the person pressed a button that says so, and
        // making them press a second one inside the box that also says so would
        // be a door behind a door.
        box?.querySelector('[data-bc="build"]')?.click();
    });

    stopBtn.addEventListener('click', async () => {
        if (!confirm(t('mon.stopConfirm'))) return;
        try { await api(`/api/projects/${encodeURIComponent(prefix)}/stop`, { method: 'POST' }); }
        catch (e) { toast(e.message, 'error'); }
    });

    document.getElementById('m-reset').addEventListener('click', async () => {
        if (running) { toast(t('mon.resetWhileRunning'), 'error'); return; }
        if (!confirm(t('mon.resetConfirm'))) return;
        try {
            const r = await api(`/api/projects/${encodeURIComponent(prefix)}/reset-stage1`, { method: 'POST' });
            toast(t('mon.resetDone', { modified: r.modified, total: r.total }), 'ok');
            refreshGrid();
        } catch (e) {
            toast(e.message, 'error');
        }
    });

    setCleanup(() => {
        es.close();
        clearInterval(jobPoll);
        window.removeEventListener('resize', fitLog);
        document.removeEventListener('visibilitychange', onVisible);
    });
}
