/* What every screen uses: escaping, the server call, toasts, formats, labels, the trail. */

import { t, i18n } from '../i18n.js';

export const app = document.getElementById('app');
const breadcrumbs = document.getElementById('breadcrumbs');

// --- Helpers ---

export function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// "#3 · " before a review's figures, or nothing for a review saved before they
// were counted — its place in the sequence was never recorded.
export function roundPrefix(round) {
    return round ? t('rev.round', { n: round }) + ' · ' : '';
}

// A review finding's quote. When the passage crosses a line break it is shown
// as the translation has it, breaks marked: the model quotes on one line and
// judges by its quote, so "run into the narration" about a reply already on its
// own line can only be seen to be wrong with the line breaks in view.
export function findingQuote(f) {
    if (!f.inText) return `<div class="rev-quote">«${esc(f.quote)}»</div>`;
    const lines = esc(f.inText).split(/\n+/).join('<span class="rev-nl">⏎</span><br>');
    return `<div class="rev-quote" title="${esc(t('rev.inTextHint'))}">«${lines}»</div>`;
}

// Marks a glossary proposal that came from the translation review rather than
// the glossary's own: its quote is from the translation, not the book.
export function fromTranslation(m) {
    return m.from === 'translation'
        ? `<span class="badge b-disputed" title="${esc(t('gloss.fromReviewHint'))}">${esc(t('gloss.fromReview'))}</span> ` : '';
}

// A proposed glossary edit in one line: what would change, and how.
export function glossaryEditText(g) {
    const fields = Object.entries(g.fix || {}).map(([k, v]) => `${k} «${v}»`).join(', ');
    switch (g.action) {
        case 'add': return `+ ${g.fix?.original} → «${g.fix?.translation}»`;
        case 'remove': return `− ${g.entry}`;
        case 'merge': return `${g.entry} ⇒ ${g.mergeInto}`;
        case 'link': return `${g.entry} = ${g.linkTo}`;
        default: return `${g.entry}: ${fields}`;
    }
}

export async function api(url, opts = {}) {
    if (opts.body !== undefined) {
        opts.headers = { 'Content-Type': 'application/json', ...opts.headers };
        opts.body = JSON.stringify(opts.body);
    }
    const r = await fetch(url, opts);
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
        // The body rides along on the error: a refusal can carry more than a
        // sentence — where a pasted answer broke, for one — and a caller that
        // only wants the sentence still gets it from `message`.
        const err = new Error(data.error || `HTTP ${r.status}`);
        err.data = data;
        throw err;
    }
    return data;
}

// How long a message stays. Four seconds was enough to notice that something had
// happened and never enough to read what: a line number, a model's complaint, a
// count worth arguing with. A minute for anything that went wrong or offers to be
// undone, half of that for a notice that something went right.
const TOAST_MS = { error: 60000, offer: 60000, notice: 30000 };
// At a minute apiece they accumulate, and a stack tall enough to cover the page
// is a worse loss than the message it buries. The newest are the ones worth
// keeping, so the oldest leaves.
const TOAST_MAX = 5;

/**
 * A message that waits to be read, optionally with a way to take back what
 * caused it.
 *
 * Stacks upward from the bottom right: the newest arrives nearest the corner and
 * pushes its elders up, which is the order they were read in. Every one carries
 * a close button, because a minute is long enough to be in the way, and hovering
 * stops the clock, because text that disappears halfway through being selected
 * cannot be copied.
 */
export function toast(msg, kind = '', offer = null) {
    const box = document.getElementById('toast');
    const el = document.createElement('div');
    el.className = `t ${kind}`;

    const body = document.createElement('span');
    body.className = 't-text';
    body.textContent = msg;
    el.appendChild(body);

    if (offer) {
        const btn = document.createElement('button');
        btn.className = 't-undo';
        btn.textContent = offer.label;
        btn.addEventListener('click', async () => {
            btn.disabled = true;
            el.remove();
            try { await offer.action(); }
            catch (e) { toast(t('common.error', { msg: e.message }), 'error'); }
        });
        el.appendChild(btn);
    }

    const close = document.createElement('button');
    close.className = 't-close';
    close.textContent = '✕';
    close.title = t('common.close');
    close.addEventListener('click', () => el.remove());
    el.appendChild(close);

    box.appendChild(el);
    while (box.children.length > TOAST_MAX) box.firstElementChild.remove();

    const ms = offer ? TOAST_MS.offer : (kind === 'error' ? TOAST_MS.error : TOAST_MS.notice);
    let timer = setTimeout(() => el.remove(), ms);
    el.addEventListener('mouseenter', () => clearTimeout(timer));
    el.addEventListener('mouseleave', () => { timer = setTimeout(() => el.remove(), ms); });
}

export function fmtDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    return d.toLocaleString(i18n.dateLocale(), { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}

/** A day without a time of day: right for a build date, where the hour is noise. */
export function fmtDay(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleDateString(i18n.dateLocale(), { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function statusLabel(s) { return t(`status.${s}`); }

// The runnable stages under the names the pipeline shows them by, so the log and
// the roadmap call the same thing the same thing.
// The runnable stage each whole-book call belongs to, so the box can name itself
// after the step a person pressed rather than after an internal kind.
export const BOOK_STAGE_OF = { passport: 'passport', povmap: 'povmap', glossary: 'glossary', translation: 'review', structure: 'structure' };
export const STAGE_BOOK_CALL = { passport: 'passport', glossary: 'glossary', review: 'translation' };

export const STAGE_LABEL = {
    '1': 'mon.stepExtract',
    glossary: 'mon.stepReview',
    passport: 'mon.stepPassport',
    povmap: 'mon.stepPovMap',
    structure: 'book.structure',
    '2': 'mon.stepTranslate',
    review: 'mon.stepAssess',
    export: 'mon.stepExport',
};
export function stageLabel(stage) { return STAGE_LABEL[stage] ? t(STAGE_LABEL[stage]) : String(stage); }

// Compact token/number formatting: 1234 → "1.2k", 3_400_000 → "3.4M".
export function fmtNum(n) {
    n = Number(n) || 0;
    if (n < 1000) return String(n);
    if (n < 1e6) return (n / 1e3).toFixed(n < 1e4 ? 1 : 0) + 'k';
    return (n / 1e6).toFixed(n < 1e7 ? 2 : 1) + 'M';
}

// Localized labels for the per-operation usage breakdown.
function usageStageLabel(stage) {
    const key = `usage.stage.${stage}`;
    const label = t(key);
    return label === key ? stage : label;
}

// Render the full token-spend panel for the monitor view from metadata.usage.
export function usagePanelHtml(usage) {
    if (!usage || !usage.totalCalls) {
        return `<div class="usage-panel empty">${esc(t('usage.none'))}</div>`;
    }
    const stages = Object.keys(usage.byStage || {})
        .map(k => ({ k, ...usage.byStage[k] }))
        .sort((a, b) => b.totalTokens - a.totalTokens);
    const models = Object.keys(usage.byModel || {})
        .map(k => ({ k, ...usage.byModel[k] }))
        .sort((a, b) => b.totalTokens - a.totalTokens);

    const stageRows = stages.map(s => `
        <tr><td>${esc(usageStageLabel(s.k))}</td><td>${fmtNum(s.calls)}</td>
        <td>${fmtNum(s.inputTokens)}</td><td>${fmtNum(s.outputTokens)}</td>
        <td>${fmtNum(s.totalTokens)}</td></tr>`).join('');
    const modelRows = models.map(m => `
        <tr><td>${esc(m.k)}</td><td>${fmtNum(m.calls)}</td>
        <td>${fmtNum(m.inputTokens)}</td><td>${fmtNum(m.outputTokens)}</td>
        <td>${fmtNum(m.totalTokens)}</td></tr>`).join('');

    return `
    <div class="usage-panel">
        <div class="usage-totals">
            <div class="usage-stat"><span class="num">${fmtNum(usage.totalCalls)}</span><span class="lbl">${esc(t('usage.calls'))}</span></div>
            <div class="usage-stat"><span class="num">${fmtNum(usage.inputTokens)}</span><span class="lbl">${esc(t('usage.input'))}</span></div>
            <div class="usage-stat"><span class="num">${fmtNum(usage.outputTokens)}</span><span class="lbl">${esc(t('usage.output'))}</span></div>
            <div class="usage-stat total"><span class="num">${fmtNum(usage.totalTokens)}</span><span class="lbl">${esc(t('usage.total'))}</span></div>
        </div>
        <table class="usage-table">
            <thead><tr><th>${esc(t('usage.byStage'))}</th><th>${esc(t('usage.calls'))}</th><th>${esc(t('usage.input'))}</th><th>${esc(t('usage.output'))}</th><th>${esc(t('usage.total'))}</th></tr></thead>
            <tbody>${stageRows}</tbody>
        </table>
        ${models.length ? `<table class="usage-table">
            <thead><tr><th>${esc(t('usage.byModel'))}</th><th>${esc(t('usage.calls'))}</th><th>${esc(t('usage.input'))}</th><th>${esc(t('usage.output'))}</th><th>${esc(t('usage.total'))}</th></tr></thead>
            <tbody>${modelRows}</tbody>
        </table>` : ''}
    </div>`;
}


export function setCrumbs(html) { breadcrumbs.innerHTML = html; }

/**
 * The book's name in a trail, as a way back to its monitor.
 *
 * Written out on four pages and forgotten on the fifth: the glossary had the
 * name as plain text, so the way back from it was the browser's own button. A
 * helper because five copies of a link is five chances to leave one flat.
 *
 * The monitor keeps its name unlinked on purpose — it is the page being pointed
 * at, and a trail that leads to where you already are is furniture.
 */
export function crumbBook(prefix) {
    return `<a href="#/monitor/${encodeURIComponent(prefix)}">${esc(prefix)}</a>`;
}
export function crumbHome() { return `<a href="#/">${esc(t('nav.projects'))}</a>`; }

/** The help button a screen carries, pointing at its own article. */
export function helpLink(topic) {
    return `<a class="btn" href="#/help/${topic}" title="${esc(t('help.screenTitle'))}">${esc(t('help.link'))}</a>`;
}
