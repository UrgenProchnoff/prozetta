/* The chat route on the monitor and in the glossary (docs/CHAT.*). */

import { esc, api, toast, fmtDate, STAGE_LABEL, fmtNum } from './core.js';
import { createDelivery } from './delivery.js';
import { t } from '../i18n.js';
import { ask } from './dialog.js';
import { exchangeHtml as carryHtml, wireExchange } from './exchange.js';
import { phaseSection, factsHtml } from './phase-card.js';

/**
 * The monitor's steps for a book translated in one chat. Assessment and export
 * are the pipeline's own and keep their names; the rest run the chat tools.
 * The reference check and the pruning are not among them: they work on the
 * glossary and are run from its editor, in either mode.
 */
export const CHAT_STAGES = new Set(['c.project', 'c.prep', 'c.batch', 'c.fix']);
Object.assign(STAGE_LABEL, {
    'c.project': 'chat.stepProject', 'c.prep': 'chat.stepPrep', 'c.reference': 'chat.stepReference',
    'c.prune': 'chat.stepPrune', 'c.batch': 'chat.stepBatch', 'c.fix': 'chat.stepFix',
});
/** The tool behind a step, which is also its folder of requests and answers. */
const CHAT_TOOL = { 'c.prep': 'prep', 'c.reference': 'reference', 'c.prune': 'prune', 'c.batch': 'batch', 'c.fix': 'batch' };

/** The step a running chat job belongs to, from its `tool.command`. */
export function chatJobStep(job) {
    if (!job) return null;
    if (job === 'prep.init') return 'c.project';
    if (job === 'batch.fix') return 'c.fix';
    return { prep: 'c.prep', batch: 'c.batch' }[String(job).split('.')[0]] || null;
}

/**
 * Findings of the translation review nobody has decided on yet: neither queued
 * for a fix nor dismissed. While there are any, the book is not done, whatever
 * the chunk statuses say — "assemble the book" arrived just when the review had
 * found fourteen places to fix.
 */
export function undecidedFindings(s) {
    const r = s?.translationReview;
    return r && !r.broken ? r.open.filter(f => !f.queued).length : 0;
}

/**
 * Several narrators tell the book in the first or second person, and nobody
 * has said who tells which chunk: every chunk is then "undetermined", and the
 * translator is told to avoid gendered forms around "I".
 */
export const mapMissing = (p) => p && !p.broken && p.kind !== 'nonfiction'
    && (p.person === 'first' || p.person === 'second') && p.characters > 1 && !p.spans;

/**
 * The chat route's part of a phase: what its main button does next, the
 * options and requests in its card, and the requests carried by hand.
 *
 * The main button does the next thing the step needs — build the requests,
 * send them, apply the answers — and carries on to the one after while the
 * page is open.
 * How they are sent is the tabs' business (delivery.js). By hand it stops at
 * the requests, and the card is where they go out and the answers come back,
 * written under the names the tools read, so the command line and the page can
 * take turns on one project.
 *
 * On the monitor the phase card is drawn by the monitor (`drawCard`): this
 * gives it the card's body (`body`), its main action (`primary`, run by
 * `start`) and its ⋯ menu (`menu`, run by `perform`), and leaves out the
 * buttons of its own that would repeat them. The glossary draws the same
 * card itself for the reference check and the pruning, buttons included,
 * with `anyMode` (whatever the book's mode) and `onJobStarted` (it has no
 * event stream and watches the job it started).
 *
 * @param {object} ctx  el, summary(), selected(), appendSeparator(), onChange(),
 *                      [drawCard()], [anyMode], [onJobStarted()]
 */
export function createChatRoute(prefix, ctx) {
    const P = encodeURIComponent(prefix);
    const el = ctx.el;
    let chat = null;   // GET /api/projects/:p/chat
    let chain = null;  // { stage, last } — what Start is carrying on through
    // Fixes by API: the boxes "new chat" and "no summary" as the person left
    // them, null while untouched. Untouched they are ticked: a new chat without
    // the book is always smaller than the one it would go on in.
    let fixBoxes = null;
    let agentRan = false;  // the job under way is an agent's
    let quotaTimer = null; // the quota asked shortly after a turn an agent carried
    let quotaAt = 0;       // when it was last asked so
    const delivery = createDelivery(prefix, { el, chat: () => chat, redraw: () => draw() });

    const answered = x => (x?.prompts || []).filter(p => p.answered).length;
    const allAnswered = x => !!x && x.prompts.length > 0 && answered(x) === x.prompts.length;
    const queuedCount = s => (s?.adviceQueue || []).reduce((n, q) => n + q.items.length, 0);
    // A fix turn is made of chunks, however much advice each has.
    const queuedChunks = s => (s?.adviceQueue || []).filter(q => q.items.length).length;
    const pad = n => String(n).padStart(3, '0');
    const mb = chars => t('chat.mb', { mb: (chars / 1048576).toFixed(2) });

    async function load() {
        try { chat = await api(`/api/projects/${P}/chat`); } catch { /* keep what was there */ }
        return chat;
    }

    const mode = () => chat?.mode || 'chunks';

    /** What the inputs of the card say now; absent inputs are absent options. */
    function values() {
        const q = id => el.querySelector('#' + id);
        const num = id => { const v = q(id)?.value; return v && Number(v) > 0 ? Number(v) : undefined; };
        const box = id => !!q(id)?.checked;
        return {
            tokens: num('ch-tokens'),
            reference: q('ch-reference')?.value || undefined, refFile: q('ch-reffile')?.value || undefined,
            replace: box('ch-replace'), minChunks: num('ch-minchunks'),
            parts: num('ch-parts'), book: box('ch-book'), separate: box('ch-separate'), target: num('ch-target'),
            size: num('ch-size'), turns: num('ch-turns'), newChat: box('ch-newchat') || box('ch-fix-newchat'), sameChat: box('ch-samechat'),
            noSummary: box('ch-nosummary') || box('ch-fix-nosummary'),
            chatTokens: num('ch-chattokens'),
        };
    }

    // --- what Start does ---

    function buildCommand(stage, v) {
        if (stage === 'c.prep') return { tool: 'prep', command: 'build', options: { reference: v.reference } };
        if (stage === 'c.reference') {
            if (!v.refFile) return { error: t('chat.needReferenceFile') };
            return { tool: 'reference', command: 'build', options: { file: v.refFile, parts: v.parts, book: v.book, separate: v.separate } };
        }
        return { tool: 'prune', command: 'build', options: { target: v.target } };
    }
    const applyCommand = (stage, v) => ({
        tool: CHAT_TOOL[stage], command: 'apply',
        options: stage === 'c.prep' ? { replace: v.replace, 'min-chunks': v.minChunks } : { replace: v.replace },
    });
    const sendCommand = (stage) => ({ tool: CHAT_TOOL[stage], command: 'run', options: delivery.options() });

    function batchRun(stage, v, pending) {
        return {
            tool: 'batch', command: 'run',
            options: {
                fix: stage === 'c.fix', size: v.size, turns: stage === 'c.fix' ? undefined : v.turns,
                'new-chat': v.newChat, 'same-chat': v.sameChat, 'no-summary': v.noSummary, force: !!pending, ...delivery.options(),
            },
        };
    }

    /** Who carried a chat or a request, in words. */
    const heldBy = (c) => t('chat.held.' + c.via, { agent: c.agent || '' });
    const sendLabel = () => t('chat.send.' + delivery.via(), { agent: delivery.agent() });

    /** The chat in use, while it is one that an agent or an API held: no web console has it. */
    const heldElsewhere = () => {
        const b = chat?.batch;
        return b?.epoch && !b.chat.closed && b.chat.via !== 'manual' ? b : null;
    };

    /** A turn to carry by hand. One for a chat no console has can only open a new one. */
    function handTurn(kind, v) {
        const held = v.newChat ? null : heldElsewhere();
        return {
            tool: 'batch', command: kind, options: { size: v.size, 'new-chat': v.newChat || !!held, 'same-chat': v.sameChat && !held },
            confirm: held ? t('chat.confirmNoConsole', { n: held.epoch, via: heldBy(held.chat) }) : null,
        };
    }

    /** The next thing a step needs, as a tool command; `manual` when only a person can do it. */
    function nextCommand(stage) {
        const v = values();
        if (CHAT_TOOL[stage] && stage !== 'c.batch' && stage !== 'c.fix') {
            const x = chat?.[CHAT_TOOL[stage]];
            if (!x?.build || !x.prompts.length) return buildCommand(stage, v);
            if (!allAnswered(x)) {
                if (delivery.manual()) return { manual: true };
                return delivery.problem() ? { error: delivery.problem() } : sendCommand(stage);
            }
            return applyCommand(stage, v);
        }
        if (stage === 'c.batch' || stage === 'c.fix') {
            const last = chat?.batch?.turns?.at(-1);
            const pending = last && !last.importedAt ? last : null;
            // An answer carried by hand and not yet imported goes in first.
            if (pending?.answers.length) return { tool: 'batch', command: 'import', options: { 'chat-tokens': v.chatTokens } };
            // By hand the next thing is a turn to carry: built here, then the
            // card shows it. One already waiting for its answer is the person's.
            if (delivery.manual()) {
                if (pending) return { manual: true, waiting: true };
                return handTurn(stage === 'c.fix' ? 'fix' : 'next', v);
            }
            if (delivery.problem()) return { error: delivery.problem() };
            // Some chats cannot be gone on with, nor asked for their summary:
            // an agent continues only conversations it holds, and an API takes only
            // so much. The next turn then opens a new chat without a summary.
            // Asked first, not discovered as a failed run.
            const b = chat?.batch;
            const stuck = !b?.epoch || b.chat.closed ? null
                : delivery.via() === 'cli' ? (b.chat.via !== 'cli' && (b.chat.via === 'api' ? 'chat.confirmApiChat' : 'chat.confirmHandChat'))
                    : b.chat.api.estimate > delivery.limit() && 'chat.confirmBigChat';
            // Going on in a chat larger than the provider's limit is the person's call.
            if (stuck && !(v.newChat && v.noSummary) && !(v.sameChat && stuck === 'chat.confirmBigChat')) {
                return {
                    ...batchRun(stage, { ...v, newChat: true, noSummary: true }, pending),
                    confirm: t(stuck, { n: b.epoch, agent: delivery.agent(), k: fmtNum(b.chat.api.estimate || 0), limit: fmtNum(delivery.limit()) }),
                    cancelToManual: b.chat.via === 'manual',
                };
            }
            // Another agent than the chat's: the tool asks the old one for its
            // summary and opens a new chat, which spends on both subscriptions.
            const other = b?.epoch && !b.chat.closed && delivery.via() === 'cli' && b.chat.agent !== delivery.agent();
            if (other && !v.noSummary) {
                return { ...batchRun(stage, { ...v, newChat: true, sameChat: false }, pending),
                    confirm: t('chat.confirmOtherAgent', { n: b.epoch, old: b.chat.agent, agent: delivery.agent() }) };
            }
            return { ...batchRun(stage, v, pending), confirm: pending ? t('chat.confirmForce', { n: pending.n }) : null };
        }
        return null;
    }

    const cleanOptions = o => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v !== undefined && v !== false && v !== ''));

    async function runCommand(cmd) {
        // A summary goes the way its chat went.
        agentRan = cmd.options?.via === 'cli' || (cmd.command === 'summary' && heldElsewhere()?.chat.via === 'cli');
        try {
            await api(`/api/projects/${P}/chat/run`, { method: 'POST', body: { tool: cmd.tool, command: cmd.command, options: cleanOptions(cmd.options) } });
            ctx.appendSeparator(t('mon.logRunSeparator', { stage: t(`chat.cmd.${cmd.tool}.${cmd.command}`) }));
            toast(t('mon.stageStarted', { stage: t(`chat.cmd.${cmd.tool}.${cmd.command}`) }), 'ok');
            // The page is told the job started and watches for its end: the
            // monitor through its event stream and asking besides, the glossary
            // editor by asking.
            ctx.onJobStarted?.();
            return true;
        } catch (e) {
            chain = null;
            toast(e.message, 'error');
            return false;
        }
    }

    /** Create the project: { mode, lang, suffix, tokens }. Throws to the card that asked. */
    async function init(body) {
        await api(`/api/projects/${P}/chat/init`, { method: 'POST', body });
        ctx.appendSeparator(t('mon.logRunSeparator', { stage: t('chat.cmd.prep.init') }));
        ctx.onJobStarted?.();
    }

    async function start(stage) {
        const cmd = nextCommand(stage);
        if (!cmd) return;
        if (cmd.error) { toast(cmd.error, 'error'); return; }
        if (cmd.manual) { openManual(); toast(t(cmd.waiting ? 'chat.waitingAnswer' : 'chat.builtManual'), 'ok'); return; }
        if (cmd.confirm && !await ask(cmd.confirm)) { if (cmd.cancelToManual) openManual(); return; }
        chain = { stage, last: cmd.command };
        await runCommand(cmd);
    }

    /** A job has ended: take in what it wrote, and carry Start on if it was Start's. */
    async function onJobEnd(code) {
        const was = chain;
        chain = null;
        // The turn that opened the new chat is in: the next one goes on in it.
        const newChat = el.querySelector('#ch-newchat');
        if (newChat && was?.last === 'import' && code === 0) newChat.checked = false;
        await load();
        // The quota is asked anew only when an agent spent some: every
        // asking starts it. Not again when a turn of this job has just had it asked.
        clearTimeout(quotaTimer);
        delivery.load(agentRan && Date.now() - quotaAt > 30000);
        agentRan = false;
        draw();
        ctx.onChange();
        if (!was || code !== 0) return;
        const next = nextCommand(was.stage);
        if (!next || next.error || next.confirm || next.command === was.last) return;
        if (next.manual) { toast(t('chat.builtManual'), 'ok'); return; }
        // A turn built by hand is not followed by another.
        if (was.last === 'next' || was.last === 'fix') return;
        // An answer carried back by hand is followed by the next turn, built,
        // so that it is there to be copied — unless the chat is nearly full,
        // when what it needs first is its summary, asked in the same chat.
        if (was.last === 'import' && (chatNearlyFull() || !(next.command === 'next' || next.command === 'fix'))) return;
        // Replacing a glossary is a decision, not a step.
        if (next.command === 'apply' && was.stage === 'c.prep' && ctx.summary()?.glossaryCount && !values().replace) {
            toast(t('chat.readyToApply'), 'ok');
            return;
        }
        chain = { stage: was.stage, last: next.command };
        await runCommand(next);
    }

    function openManual() {
        delivery.choose('manual');
        const box = el.querySelector('#ch-manual');
        box?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    // --- the card ---

    function books(selected = '') {
        // The book itself is no earlier book of its series.
        return (chat?.books || []).filter(b => b !== `${prefix}.txt`).map(b => `<option value="${esc(b)}" ${b === selected ? 'selected' : ''}>${esc(b)}</option>`).join('');
    }

    function reportHtml(r) {
        const list = items => esc(items.slice(0, 300).join(', ') + (items.length > 300 ? ' …' : ''));
        const rows = [
            ['single', t('chat.report.single', { n: r.minChunks })], ['notFound', t('chat.report.notFound')],
            ['missingForms', t('chat.report.missingForms')], ['taken', t('chat.report.taken')],
            ['unconfirmed', t('chat.report.unconfirmed')],
        ].filter(([k]) => r[k]?.length).map(([k, label]) => `<details><summary>${esc(label)}: ${r[k].length}</summary><div class="chat-list">${list(r[k])}</div></details>`).join('');
        return `<div class="chat-report">
            <div>${esc(t('chat.report.head', { entries: r.entries, names: r.names, terms: r.terms, at: fmtDate(r.appliedAt) }))}
            ${r.withReference ? esc(' ' + t('chat.report.confirmed', { n: r.confirmed })) : ''}</div>
            ${rows}
        </div>`;
    }

    // --- requests carried by hand (ui/exchange.js) ---

    /** What each exchange on the card does with a copy and a pasted answer, by its id. */
    const exchanges = new Map();
    const fileUrl = (dir, name) => `/api/projects/${P}/chat/file?dir=${dir}&name=${encodeURIComponent(name)}`;
    const fileText = async (dir, name) => (await api(fileUrl(dir, name))).text;
    const saveAnswer = (dir, name, text) => api(`/api/projects/${P}/chat/answer`, { method: 'POST', body: { dir, name, text } });

    /** An exchange drawn into the card: its HTML now, its handlers when the card is wired. */
    function carried(id, x, handlers) {
        exchanges.set(id, handlers);
        return carryHtml({ id, ...x });
    }

    /** Wire the exchanges drawn inside `root`; after every drawing of the card. */
    function wireExchanges(root) {
        root.querySelectorAll('.exchange[data-id]').forEach(ex => {
            const h = exchanges.get(ex.dataset.id);
            if (h) wireExchange(ex, h);
        });
    }

    /** The answer taken in: the card read and drawn again. */
    async function taken() {
        await load();
        draw();
        ctx.onChange();
    }

    function exchangeHtml(stage) {
        const tool = CHAT_TOOL[stage];
        const x = chat[tool];
        const s = ctx.summary();
        const prepRef = x?.build?.reference ? x.build.reference.replace(/^txt\//, '') : '';
        // The earlier book's translation is picked from txt/, and a file not
        // there yet is uploaded into it from beside the list.
        const upload = target => `<button data-ch="upload" data-for="${target}" title="${esc(t('chat.uploadTitle'))}">${esc(t('chat.upload'))}</button>`;
        const opts = {
            'c.prep': `<label>${esc(t('chat.reference'))} <select id="ch-reference" data-keep>
                    <option value="">${esc(t('chat.noReference'))}</option>${books(prepRef)}</select></label>
                ${upload('ch-reference')}
                <label title="${esc(t('chat.minChunksTitle'))}">${esc(t('chat.minChunks'))} <input id="ch-minchunks" data-keep type="number" min="1" placeholder="2" style="width:56px"></label>
                ${s?.glossaryCount ? `<label><input id="ch-replace" data-keep type="checkbox"> ${esc(t('chat.replaceGlossary', { n: s.glossaryCount }))}</label>` : ''}`,
            'c.reference': `<label>${esc(t('chat.referenceFile'))} <select id="ch-reffile" data-keep>
                    <option value="">—</option>${books()}</select></label>
                ${upload('ch-reffile')}
                <label>${esc(t('chat.parts'))} <input id="ch-parts" data-keep type="number" min="1" placeholder="${esc(t('chat.auto'))}" style="width:70px"></label>
                <label title="${esc(t('chat.withBookTitle'))}"><input id="ch-book" data-keep type="checkbox"> ${esc(t('chat.withBook'))}</label>
                <label title="${esc(t('chat.separateTitle'))}"><input id="ch-separate" data-keep type="checkbox"> ${esc(t('chat.separate'))}</label>
                <label><input id="ch-replace" data-keep type="checkbox"> ${esc(t('chat.replaceFindings'))}</label>`,
            'c.prune': `<label>${esc(t('chat.target'))} <input id="ch-target" data-keep type="number" min="1" placeholder="800" style="width:80px"></label>
                <label><input id="ch-replace" data-keep type="checkbox"> ${esc(t('chat.replaceFindings'))}</label>
                ${chat.glossaryWords ? `<span class="cfg-hint">${esc(t(chat.glossaryWords < 800 ? 'chat.pruneNotNeeded' : 'chat.pruneWords', { n: chat.glossaryWords }))}</span>` : ''}`,
        }[stage];
        const built = x?.build
            ? t('chat.builtAt', { at: fmtDate(x.build.createdAt), n: x.prompts.length }) + (x.build.reference ? ` · ${x.build.reference}` : '')
            : t('chat.notBuilt');
        const prompts = x?.prompts || [];
        const rows = prompts.length && delivery.manual() ? carried('ch-' + tool, {
            actions: ctx.drawCard ? `<button type="button" data-ch="build">${esc(t('chat.rebuild'))}</button>` : '',
            prompts: prompts.map(p => ({ size: mb(p.chars), answered: p.answered, stale: p.stale, href: fileUrl(tool, p.name) + '&download=1' })),
        }, {
            copy: (k) => fileText(tool, prompts[k].name),
            save: async (k, text) => {
                const saved = await saveAnswer(tool, prompts[k].answer, text);
                toast(t(saved.added ? 'chat.povAdded' : 'chat.answerTaken'), 'ok');
                await taken();
                if (allAnswered(chat?.[tool])) toast(t('chat.allAnswered'), 'ok');
            },
        }) : '';
        const hint = tool === 'reference' && x?.build?.separate ? t('chat.manualHint.separate') : t('chat.manualHint.' + tool);
        const facts = factsHtml([
            built,
            x?.prompts?.length ? t('chat.answers', { n: answered(x), total: x.prompts.length }) : '',
            x?.sent ? t('chat.sentUsed', { via: heldBy(x.sent), model: x.sent.model || '?', turns: x.sent.turns, context: fmtNum(x.sent.context || 0) }) : '',
        ]);
        // The glossary draws this card itself and keeps its own buttons; on
        // the monitor the phase card's main button and ⋯ menu stand for them.
        const buttons = ctx.drawCard ? '' : `<div class="chat-row"><span class="spacer"></span>
                <button data-ch="build">${esc(t(x?.build ? 'chat.rebuild' : 'chat.build'))}</button>
                ${!delivery.manual() && x?.prompts?.length && !allAnswered(x) ? `<button data-ch="run" ${delivery.problem() ? 'disabled' : ''}>${esc(sendLabel())}</button>` : ''}
                ${allAnswered(x) ? `<button data-ch="apply" class="primary">${esc(t('chat.apply'))}</button>` : ''}
            </div>`;
        return `<p class="ph-lead">${esc(t('chat.purpose.' + tool))}</p>
            ${deliverySection(true)}
            ${phaseSection(t('ph.secOptions'), `<div class="chat-row">${opts}</div>`)}
            ${phaseSection(t('ph.secRequests'), facts
                + (stage === 'c.prep' && x?.report ? reportHtml(x.report) : '')
                + (rows ? `<div id="ch-manual"><div class="cfg-hint">${esc(hint)}</div>${rows}</div>` : '')
                + buttons)}`;
    }

    /** `afterLead`: what the page puts right under the step's explanation (the fixes' queue). */
    function batchHtml(kind, afterLead = '') {
        const b = chat.batch;
        const s = ctx.summary();
        const turns = b?.turns || [];
        const last = turns.at(-1);
        const pending = last && !last.importedAt ? last : null;
        // The last one of this step's own: a translation turn says nothing about the fixes.
        const lastDone = turns.findLast(tr => tr.importedAt && (tr.kind === 'fix') === (kind === 'fix'));
        // A turn for a chat an API or an agent held has no console to be pasted into.
        const noConsole = pending && !pending.newChat && !pending.answers.length ? heldElsewhere() : null;
        const byHand = delivery.manual();
        // By API the chat has another size and another limit.
        const size = delivery.via() === 'api' ? { estimate: b?.chat.api.estimate, limit: delivery.limit() } : b?.chat;
        const chatLine = b?.epoch
            ? t('chat.chatLine', { n: b.epoch, k: fmtNum(size.estimate || 0), limit: fmtNum(size.limit),
                how: t(b.chat.measured && delivery.via() !== 'api' ? 'chat.measured' : 'chat.assumed') })
                + ' · ' + heldBy(b.chat)
                + (b.summaries.length ? ' · ' + t('chat.summaries', { list: b.summaries.join(', ') }) : '')
                + (b.chat.closed ? ' · ' + t('chat.closed') : '')
            : t('chat.noChatYet');
        const full = chatNearlyFull();
        const queued = queuedCount(s);
        // Only a chat this way of sending can go on with: by hand one a console
        // has, through an agent one it holds; by API any.
        const canGoOn = b?.epoch && !b.chat.closed
            && (byHand ? !heldElsewhere() : delivery.via() !== 'cli' || (b.chat.via === 'cli' && b.chat.agent === delivery.agent()));

        // A turn waiting for its answer shows the chat it was built for, so that
        // building it again after a reload does not move it to the old one.
        // The book remembers the size last sent, one for translation, one for fixes.
        // Fixes by API have boxes of their own, not kept by their id: their
        // default must not pass to the other tabs, nor the other way.
        const apiFix = kind === 'fix' && delivery.via() === 'api';
        const fix = fixBoxes || { newChat: !!b?.epoch, noSummary: !!b?.epoch };
        const newChatBox = apiFix ? `<input id="ch-fix-newchat" type="checkbox" ${fix.newChat ? 'checked' : ''}>`
            : `<input id="ch-newchat" data-keep type="checkbox" ${byHand && pending?.newChat ? 'checked' : ''}>`;
        const noSummaryBox = apiFix ? `<input id="ch-fix-nosummary" type="checkbox" ${fix.noSummary ? 'checked' : ''}>`
            : '<input id="ch-nosummary" data-keep type="checkbox">';
        const opts = `<label>${esc(t('chat.size'))} <input id="ch-size" data-keep type="number" min="1" value="${b?.sizes?.[kind] || chat.defaults.size}" style="width:56px"></label>
            ${kind === 'next' && !byHand ? `<label title="${esc(t('chat.turnsTitle'))}">${esc(t('chat.turns'))} <input id="ch-turns" data-keep type="number" min="1" placeholder="${esc(t('chat.turnsAll'))}" style="width:110px"></label>` : ''}
            <label title="${esc(t(apiFix ? 'chat.newChatFixTitle' : 'chat.newChatTitle'))}">${newChatBox} ${esc(t('chat.newChat'))}</label>
            ${canGoOn ? `<label title="${esc(t('chat.sameChatTitle'))}"><input id="ch-samechat" data-keep type="checkbox"> ${esc(t('chat.sameChat'))}</label>` : ''}
            ${byHand ? '' : `<label title="${esc(t('chat.noSummaryTitle'))}">${noSummaryBox} ${esc(t('chat.noSummary'))}</label>`}`;

        const refused = lastDone?.refused?.length ? ': ' + lastDone.refused.map(r => `${r.id} (${r.code})`).join(', ') : '';
        const lastText = lastDone ? t(kind === 'fix' ? 'chat.lastFixTurn' : 'chat.lastTurn', {
            n: lastDone.n, chunks: lastDone.chunks, accepted: lastDone.accepted ?? '—', refused: lastDone.refused.length,
        }) + refused : '';

        // Beside the request, not in the ⋯ menu: a turn built with the wrong
        // size, or not wanted after all, is noticed while looking at it.
        const dropButton = `<button type="button" data-ch="drop-turn" title="${esc(t('chat.dropTurnTitle'))}">${esc(t('chat.dropTurn'))}</button>`;
        const rebuildButton = `<button type="button" data-ch="rebuild-turn" title="${esc(t('chat.rebuildTurnTitle'))}">${esc(t('chat.rebuildTurn'))}</button>`;
        let manual;
        if (noConsole) {
            manual = `<div class="chat-prompt" data-kind="${pending.kind}">
                <div>${esc(t(pending.kind === 'fix' ? 'chat.noConsoleFix' : 'chat.noConsoleTurn',
                    { turn: pending.n, chunks: pending.chunks, n: noConsole.epoch, via: heldBy(noConsole.chat) }))}</div>
                <div class="chat-row">${dropButton}<button data-ch="rebuild-turn">${esc(t('chat.rebuildNewChat'))}</button></div>
            </div>`;
        } else if (pending) {
            // The turn to carry. Its answer saved and not yet taken in, the
            // card's main button imports it.
            const turnLabel = t(pending.kind === 'fix' ? 'chat.fixTurnN' : 'chat.turnN', { n: pending.n, chunks: pending.chunks });
            manual = pending.answers.length
                ? `<div class="chat-row"><strong>${esc(turnLabel)}</strong>
                    <span class="cfg-hint">${esc(t('chat.answerSaved', { files: pending.answers.join(', ') }))}</span>
                    <span class="spacer"></span>${dropButton}</div>`
                : carried('ch-turn', {
                    prompts: [{ label: turnLabel, size: pending.tokens ? '~' + fmtNum(pending.tokens) : '',
                        note: t(pending.newChat ? 'chat.pasteNew' : 'chat.pasteSame', { n: pending.epoch }), noteKind: pending.newChat ? 'warn' : 'ok',
                        href: pending.file ? fileUrl('batch', pending.file) + '&download=1' : '' }],
                    fields: `<label title="${esc(t('chat.chatTokensTitle'))}">${esc(t('chat.chatTokens'))}
                        <input id="ch-chattokens" data-keep type="number" min="1" style="width:110px"></label>`,
                    actions: dropButton + rebuildButton,
                    saveLabel: t('chat.saveImport'),
                }, {
                    copy: () => fileText('batch', pending.file),
                    save: async (k, text) => {
                        const tokens = values().chatTokens;
                        await saveAnswer('batch', `answer_${pad(pending.n)}.txt`, text);
                        // Followed, when it is in, by the next turn built (onJobEnd).
                        chain = { stage: ctx.selected(), last: 'import' };
                        await runCommand({ tool: 'batch', command: 'import', options: { 'chat-tokens': tokens } });
                        await taken();
                    },
                });
        } else {
            const summaryWaiting = b?.summaryPrompt && !b.chat.closed;
            manual = `<div class="chat-row">
                    ${ctx.drawCard ? '' : `<button data-ch="next" data-kind="${kind}" ${kind === 'fix' && !queued ? 'disabled' : ''}>${esc(t(kind === 'fix' ? 'chat.buildFixTurn' : 'chat.buildTurn'))}</button>`}
                    ${b?.epoch && !b.chat.closed && !heldElsewhere() ? `<button data-ch="summary" title="${esc(t('chat.askSummaryTitle'))}">${esc(t('chat.askSummary'))}</button>` : ''}
                </div>
                ${summaryWaiting ? carried('ch-summary', { prompts: [{ label: t('chat.summaryPrompt', { n: b.epoch }), href: fileUrl('batch', b.summaryPrompt) + '&download=1' }] }, {
                    copy: () => fileText('batch', b.summaryPrompt),
                    save: async (k, text) => {
                        await saveAnswer('batch', `summary_${b.epoch}.txt`, text);
                        toast(t('chat.summarySaved'), 'ok');
                        await taken();
                    },
                }) : ''}`;
        }

        const fullText = full ? chatLine + ' — ' + t(byHand ? 'chat.nearlyFull' : 'chat.nearlyFullAuto') : chatLine;
        // What the fixes will work on is said by the queue above and, when
        // there is none, by the main button: not a third time here.
        const facts = factsHtml([
            fullText,
            kind === 'fix' && queued ? t('chat.fixQueued', { n: queuedChunks(s), advice: queued }) : '',
            lastText,
            b?.redo && kind === 'next' ? t('chat.redo', { list: b.redo }) : '',
        ], { warn: full ? [fullText] : [] });
        const requests = byHand || pending?.answers.length
            ? `<div id="ch-manual">${byHand && !noConsole ? `<div class="cfg-hint">${esc(t('chat.manualHint.batch'))}</div>` : ''}${manual}</div>`
            : pending ? `<div class="chat-row"><span class="cfg-hint">${esc(t(pending.kind === 'fix' ? 'chat.pendingFixTurn' : 'chat.pendingTurn', { n: pending.n, chunks: pending.chunks })
                + (noConsole ? '' : ' ' + t('chat.pendingByHand')))}</span><span class="spacer"></span>${dropButton}</div>` : '';
        return `<p class="ph-lead">${esc(t(kind === 'fix' ? 'chat.purpose.fix' : 'chat.purpose.batch'))}</p>
            ${afterLead}
            ${deliverySection(true)}
            ${phaseSection(t('ph.secChat'), facts)}
            ${phaseSection(t('ph.secOptions'), `<div class="chat-row">${opts}
                <span class="spacer"></span>
                ${byHand || ctx.drawCard ? '' : `<button data-ch="run" class="primary" ${delivery.problem() || (kind === 'fix' && !queued) ? 'disabled' : ''}>${esc(t(kind === 'fix' ? 'chat.sendFix' : 'chat.send.' + delivery.via()))}</button>`}
            </div>
            ${delivery.via() === 'api' ? '<div class="cfg-hint" data-dv="cost" aria-live="polite"></div>' : ''}`)}
            ${phaseSection(t('ph.secRequests'), requests)}`;
    }

    /** Nine tenths of the chat's limit used, for the way of sending chosen. */
    function chatNearlyFull() {
        const b = chat?.batch;
        if (!b?.epoch || b.chat.closed) return false;
        const size = delivery.via() === 'api' ? { estimate: b.chat.api.estimate, limit: delivery.limit() } : b.chat;
        return (size.estimate || 0) >= size.limit * 0.9;
    }

    /** The tabs of how requests are sent, as a part of the card on a ground of its own. */
    const deliverySection = (turns = false) => phaseSection(t('dv.title'), delivery.html(turns), { panel: true });

    /** The card's body for a step: what it does, how it is sent, its options and requests. */
    function body(stage, { afterLead = '' } = {}) {
        if (!chat) return '';
        const html = {
            'c.prep': () => exchangeHtml('c.prep'),
            'c.reference': () => exchangeHtml('c.reference'),
            'c.prune': () => exchangeHtml('c.prune'),
            'c.batch': () => batchHtml('next'),
            'c.fix': () => batchHtml('fix', afterLead),
        }[stage];
        return html ? html() : '';
    }

    /**
     * The card's main action for a step, as { label, disabled, reason }; null
     * when there is none — by hand, while the answer is the person's to paste,
     * the paste box's own button is the one to press.
     */
    function primary(stage) {
        if (!chat) return null;
        if (stage === 'c.fix' && !queuedCount(ctx.summary())) return { label: t('chat.sendFix'), disabled: true, reason: t('chat.fixNothing') };
        const cmd = nextCommand(stage);
        if (!cmd || cmd.manual) return null;
        const label = {
            build: t('chat.build'), apply: t('chat.apply'), import: t('chat.import'),
            next: t('chat.buildTurn'), fix: t('chat.buildFixTurn'),
            run: stage === 'c.fix' ? t('chat.sendFix') : sendLabel(),
        }[cmd.command] || sendLabel();
        return cmd.error ? { label: sendLabel(), disabled: true, reason: cmd.error } : { label };
    }

    /** What is rare or undoes something, for the card's ⋯ menu. */
    function menu(stage) {
        const items = [];
        const x = chat?.[CHAT_TOOL[stage]];
        // By hand it stands beside the requests.
        if (stage === 'c.prep' && x?.build && !(delivery.manual() && x.prompts?.length)) items.push({ action: 'build', label: t('chat.rebuild') });
        return items;
    }

    let drawnStage = null;     // the step whose card was drawn last
    function draw() {
        // On the monitor the card is the monitor's: it asks for the body.
        if (ctx.drawCard) { ctx.drawCard(); return; }
        // The glossary shows the reference check and the pruning cards in
        // either mode: they work on the glossary, not on how it is translated.
        if (!chat || (!ctx.anyMode && mode() !== 'chat')) { el.innerHTML = ''; return; }
        // No step chosen: the monitor is pointing at the review's findings.
        if (!ctx.selected()) { el.innerHTML = ''; return; }
        // The card is redrawn when a job ends; what was typed into it stays.
        // Another step's card starts afresh: translation and fixes share inputs
        // but not their values.
        const stage = ctx.selected();
        const keep = {};
        if (stage === drawnStage) el.querySelectorAll('[data-keep]').forEach(i => { keep[i.id] = i.type === 'checkbox' ? i.checked : i.value; });
        drawnStage = stage;
        el.innerHTML = `<div class="card chat-card">${body(stage)}</div>`;
        wireExchanges(el);
        for (const [id, v] of Object.entries(keep)) {
            const i = el.querySelector('#' + CSS.escape(id));
            if (!i) continue;
            if (i.type === 'checkbox') i.checked = v; else if (v !== '') i.value = v;
        }
        drawCost();
    }

    /** How much the button would send, for the options as they stand. */
    function drawCost() {
        const stage = ctx.selected();
        if (!chat || (stage !== 'c.batch' && stage !== 'c.fix')) return;
        const s = ctx.summary();
        const b = chat.batch;
        const nothing = delivery.problem() || (stage === 'c.fix' && !queuedCount(s));
        const cmd = nothing ? null : nextCommand(stage);
        // How many turns follow changes nothing about the next one.
        const options = cmd?.command === 'run' ? { ...cmd.options, turns: undefined } : null;
        delivery.showCost(options, [b?.turnCount, b?.turns.at(-1)?.importedAt, b?.chat.closed, b?.translated, queuedCount(s)].join());
    }
    el.addEventListener('change', (e) => {
        const { id, checked } = e.target;
        if (!['ch-size', 'ch-newchat', 'ch-samechat', 'ch-nosummary', 'ch-fix-newchat', 'ch-fix-nosummary'].includes(id)) return;
        // A new chat and the same one: ticking one unticks the other.
        const q = sel => el.querySelector(sel);
        const other = { 'ch-newchat': '#ch-samechat', 'ch-fix-newchat': '#ch-samechat', 'ch-samechat': '#ch-newchat, #ch-fix-newchat' }[id];
        if (other && checked && q(other)) q(other).checked = false;
        if (q('#ch-fix-newchat') && id !== 'ch-size') {
            // By API a summary costs the whole old chat once more: off with a
            // new chat unless asked for.
            if (id !== 'ch-fix-nosummary') q('#ch-fix-nosummary').checked = q('#ch-fix-newchat').checked;
            fixBoxes = { newChat: q('#ch-fix-newchat').checked, noSummary: q('#ch-fix-nosummary').checked };
        }
        drawCost();
    });

    // Uploading the earlier book's translation into txt/. The input lives
    // outside the card, which is redrawn whenever a job ends.
    let uploadFor = null;
    const uploadInput = document.createElement('input');
    uploadInput.type = 'file';
    uploadInput.accept = '.txt,text/plain';
    uploadInput.hidden = true;
    el.after(uploadInput);
    const pick = (target, file) => {
        const select = el.querySelector('#' + CSS.escape(target));
        if (select && [...select.options].some(o => o.value === file)) select.value = file;
    };
    uploadInput.addEventListener('change', async () => {
        const file = uploadInput.files[0];
        const target = uploadFor;
        uploadInput.value = '';
        if (!file || !target) return;
        try {
            // Raw body, as the book upload sends it.
            const r = await fetch(`/api/txt-upload?name=${encodeURIComponent(file.name)}`, {
                method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file,
            });
            const data = await r.json().catch(() => ({}));
            // A file of that name already in txt/ is most likely this one,
            // uploaded before: it is chosen rather than replaced.
            const existed = r.status === 409 && data.code === 'txt_exists';
            if (!r.ok && !existed) {
                const localized = data.code ? t(`upload.err.${data.code}`) : null;
                throw new Error((localized && localized !== `upload.err.${data.code}` ? localized : data.error) || `HTTP ${r.status}`);
            }
            await load();
            draw();
            pick(target, data.file);
            if (!existed && data.encoding !== 'utf-8') toast(t('dash.uploadRecoded', { encoding: data.encoding }), 'ok');
            toast(t(existed ? 'chat.uploadExists' : 'chat.uploadDone', { file: data.file }), 'ok');
        } catch (err) {
            toast(err.message, 'error');
        }
    });

    el.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-ch]');
        if (!btn) return;
        const row = btn.closest('.chat-prompt');
        const action = btn.dataset.ch;

        if (action === 'upload') {
            uploadFor = btn.dataset.for;
            uploadInput.click();
            return;
        }

        await perform(action, btn, row);
    });

    /**
     * Do what a button of the card, or an item of the phase card's ⋯ menu,
     * says. `btn` and `row` are the button and its request, where it has them.
     */
    async function perform(action, btn = null, row = null) {
        const stage = ctx.selected();
        const v = values();
        let cmd = null;
        if (action === 'build') {
            const x = chat?.[CHAT_TOOL[stage]];
            if (x?.prompts?.some(p => p.answered) && !await ask({ text: t('chat.rebuildConfirm'), confirm: t('chat.rebuild') })) return;
            cmd = buildCommand(stage, v);
        }
        if (action === 'run') cmd = (stage === 'c.batch' || stage === 'c.fix') ? nextCommand(stage) : sendCommand(stage);
        if (action === 'apply') cmd = applyCommand(stage, v);
        if (action === 'import') cmd = { tool: 'batch', command: 'import', options: { 'chat-tokens': v.chatTokens } };
        if (action === 'next') cmd = handTurn(btn?.dataset.kind === 'fix' || stage === 'c.fix' ? 'fix' : 'next', v);
        if (action === 'rebuild-turn') {
            cmd = handTurn((row?.dataset.kind || chat?.batch?.turns?.at(-1)?.kind) === 'fix' ? 'fix' : 'next', v);
            cmd.options.force = true;
            cmd.confirm ||= t('chat.rebuildTurnConfirm');
        }
        if (action === 'summary') cmd = { tool: 'batch', command: 'summary', options: {} };
        if (action === 'drop-turn') {
            const last = chat?.batch?.turns?.at(-1);
            cmd = { tool: 'batch', command: 'drop', options: {},
                confirm: t(last?.answers.length ? 'chat.dropTurnConfirmAnswer' : 'chat.dropTurnConfirm', { n: last?.n }) };
        }
        if (!cmd) return;
        if (cmd.error) { toast(cmd.error, 'error'); return; }
        if (cmd.manual) { openManual(); return; }
        if (cmd.confirm && !await ask(cmd.confirm)) { if (cmd.cancelToManual) openManual(); return; }
        // Sending carries on into the import and the next turns by
        // itself; the other buttons do the one thing they say.
        chain = action === 'run' ? { stage, last: cmd.command } : null;
        await runCommand(cmd);
    }

    /**
     * The book's state was written while a job runs. In a run an agent carries that
     * is a turn taken in, and the quota is asked anew after each, not only when
     * the run ends. A turn's import may write the state more than once, so it
     * is asked once things have been quiet a few seconds.
     */
    function onStateChange() {
        if (!agentRan) return;
        clearTimeout(quotaTimer);
        quotaTimer = setTimeout(() => {
            if (!agentRan) return;
            quotaAt = Date.now();
            delivery.load(true);
        }, 5000);
    }

    /**
     * A job found running when the page opens, started before a reload or
     * from another tab: whether an agent carries it is read off its arguments, so
     * its quota is asked after its turns and its end as if started here.
     */
    function adoptJob(job) {
        if (!job?.running) return;
        const args = job.args || [];
        agentRan = args.some((a, i) => a === '--via' && args[i + 1] === 'cli');
    }

    return {
        load, draw, start, onJobEnd, onStateChange, adoptJob,
        body, primary, menu, perform, init,
        /** After the monitor has drawn the card: what the next turn would send by API. */
        afterDraw: () => { wireExchanges(el); drawCost(); },
        data: () => chat,
        /** Whether a command-line agent is there: true, false, or null while not yet asked. */
        agentInstalled: () => delivery.agentInstalled(),
        loadDelivery: () => delivery.load(),
        /** The book's way of sending: its tabs, whether by hand, why it cannot send, the route. */
        delivery,
        /** Those tabs as a part of a phase card. */
        deliverySection,
        mode,
        setMode(m) { if (chat) chat.mode = m; },
    };
}
