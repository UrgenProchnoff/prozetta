/* prozetta GUI — single-file SPA, no build step. UI strings via i18n (window.t). */

const app = document.getElementById('app');
const breadcrumbs = document.getElementById('breadcrumbs');

// --- Helpers ---

function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// "#3 · " before a review's figures, or nothing for a review saved before they
// were counted — its place in the sequence was never recorded.
function roundPrefix(round) {
    return round ? t('rev.round', { n: round }) + ' · ' : '';
}

// A review finding's quote. When the passage crosses a line break it is shown
// as the translation has it, breaks marked: the model quotes on one line and
// judges by its quote, so "run into the narration" about a reply already on its
// own line can only be seen to be wrong with the line breaks in view.
function findingQuote(f) {
    if (!f.inText) return `<div class="rev-quote">«${esc(f.quote)}»</div>`;
    const lines = esc(f.inText).split(/\n+/).join('<span class="rev-nl">⏎</span><br>');
    return `<div class="rev-quote" title="${esc(t('rev.inTextHint'))}">«${lines}»</div>`;
}

// Marks a glossary proposal that came from the translation review rather than
// the glossary's own: its quote is from the translation, not the book.
function fromTranslation(m) {
    return m.from === 'translation'
        ? `<span class="badge b-disputed" title="${esc(t('gloss.fromReviewHint'))}">${esc(t('gloss.fromReview'))}</span> ` : '';
}

// A proposed glossary edit in one line: what would change, and how.
function glossaryEditText(g) {
    const fields = Object.entries(g.fix || {}).map(([k, v]) => `${k} «${v}»`).join(', ');
    switch (g.action) {
        case 'add': return `+ ${g.fix?.original} → «${g.fix?.translation}»`;
        case 'remove': return `− ${g.entry}`;
        case 'merge': return `${g.entry} ⇒ ${g.mergeInto}`;
        case 'link': return `${g.entry} = ${g.linkTo}`;
        default: return `${g.entry}: ${fields}`;
    }
}

async function api(url, opts = {}) {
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
function toast(msg, kind = '', offer = null) {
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

function fmtDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    return d.toLocaleString(i18n.dateLocale(), { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}

/** A day without a time of day: right for a build date, where the hour is noise. */
function fmtDay(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleDateString(i18n.dateLocale(), { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function statusLabel(s) { return t(`status.${s}`); }

// The runnable stages under the names the pipeline shows them by, so the log and
// the roadmap call the same thing the same thing.
// The runnable stage each whole-book call belongs to, so the box can name itself
// after the step a person pressed rather than after an internal kind.
const BOOK_STAGE_OF = { passport: 'passport', povmap: 'povmap', glossary: 'glossary', translation: 'review', structure: 'structure' };
const STAGE_BOOK_CALL = { passport: 'passport', glossary: 'glossary', review: 'translation' };

const STAGE_LABEL = {
    '1': 'mon.stepExtract',
    glossary: 'mon.stepReview',
    passport: 'mon.stepPassport',
    povmap: 'mon.stepPovMap',
    structure: 'book.structure',
    '2': 'mon.stepTranslate',
    review: 'mon.stepAssess',
    export: 'mon.stepExport',
};
function stageLabel(stage) { return STAGE_LABEL[stage] ? t(STAGE_LABEL[stage]) : String(stage); }

// Compact token/number formatting: 1234 → "1.2k", 3_400_000 → "3.4M".
function fmtNum(n) {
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
function usagePanelHtml(usage) {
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

// --- Router ---

let cleanup = null; // page teardown (close SSE etc.)
// Asked before leaving a page with unsaved edits; false keeps the person there.
// It has to run here, before the page is torn down: the glossary used to ask
// from its teardown, when the address had already changed, so "Cancel" left
// just the same as "OK" and the edits went with it.
let leaveGuard = null;
let currentUrl = location.href;

function route() {
    if (leaveGuard && !leaveGuard()) {
        // Put the address back without a second hashchange; the page is untouched.
        history.replaceState(null, '', currentUrl);
        return;
    }
    leaveGuard = null;
    currentUrl = location.href;
    if (cleanup) { cleanup(); cleanup = null; }
    const raw = location.hash.replace(/^#/, '') || '/';
    // A finding sends the reader to a chunk and says which quote it meant. The
    // key rides in the URL rather than in a variable so that a reload lands in
    // the same place — the point of arriving at a quote is to work on it, and
    // work involves refreshing the page.
    const [hash, query = ''] = raw.split('?');
    const params = new URLSearchParams(query);
    const parts = hash.split('/').filter(Boolean);

    if (parts.length === 0) return renderDashboard();
    if (parts[0] === 'settings') return renderSettings();
    if (parts[0] === 'changelog') return renderChangelog();
    if (parts[0] === 'help') return renderHelp(parts[1] || '');
    if (parts[0] === 'glossary' && parts[1]) return renderGlossary(decodeURIComponent(parts[1]));
    if (parts[0] === 'passport' && parts[1]) return renderPassport(decodeURIComponent(parts[1]));
    if (parts[0] === 'history' && parts[1]) return renderHistory(decodeURIComponent(parts[1]), params);
    if (parts[0] === 'monitor' && parts[1]) return renderMonitor(decodeURIComponent(parts[1]));
    if (parts[0] === 'book' && parts[1]) return renderBook(decodeURIComponent(parts[1]));
    if (parts[0] === 'chunk' && parts[1] && parts[2] !== undefined)
        return renderChunk(decodeURIComponent(parts[1]), parseInt(parts[2], 10), params);
    renderDashboard();
}

window.addEventListener('hashchange', route);
// Closing the tab or reloading is leaving too; the browser asks in its own words.
window.addEventListener('beforeunload', (e) => {
    if (leaveGuard && !leaveGuard.quiet()) { e.preventDefault(); e.returnValue = ''; }
});

/** Guard the page against leaving with unsaved edits; `isDirty` says whether there are any. */
function guardLeaving(isDirty, message) {
    leaveGuard = Object.assign(() => !isDirty() || confirm(message), { quiet: () => !isDirty() });
}

function setCrumbs(html) { breadcrumbs.innerHTML = html; }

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
function crumbBook(prefix) {
    return `<a href="#/monitor/${encodeURIComponent(prefix)}">${esc(prefix)}</a>`;
}
function crumbHome() { return `<a href="#/">${esc(t('nav.projects'))}</a>`; }

// ============================================================
// Version and changelog
// ============================================================

// Shown in the footer of every page. The commit is what identifies a build —
// the package version moves rarely, the code moves daily — and the plus sign
// says the working tree has edits, so this instance matches no commit exactly.
async function renderVersion() {
    const el = document.getElementById('version-link');
    if (!el) return;
    let v;
    try { v = await api('/api/version'); } catch { return; }

    const parts = [`v${v.version}`];
    if (v.commit) parts.push(v.commit + (v.dirty ? '+' : ''));
    el.textContent = parts.join(' · ');
    el.title = t('ver.title', {
        version: v.version,
        commit: v.commit || '—',
        branch: v.branch || '—',
        date: v.commitDate ? fmtDate(v.commitDate) : '—',
        dirty: v.dirty ? t('ver.dirty') : '',
    });
    if (!v.changelog) el.removeAttribute('href');
    renderUpdateBadge();
}

// Whether a newer build exists, asked once per page load. The server's own
// answer is a day old at most, so asking again on every render would only
// repeat it.
let updateState = null;
async function updateInfo() {
    if (!updateState) {
        try { updateState = await api('/api/update'); }
        catch { updateState = { available: false }; }
    }
    return updateState;
}

/**
 * One word in the footer, on every page, leading to the changelog — which is
 * where the dates and the links are.
 *
 * Deliberately not a toast: an update is not urgent, and someone who opened the
 * program to translate a book did not come here to be interrupted about it.
 */
async function renderUpdateBadge() {
    const footer = document.querySelector('footer');
    if (!footer) return;
    const upd = await updateInfo();
    document.getElementById('update-badge')?.remove();
    if (!upd.available) return;
    const badge = document.createElement('a');
    badge.id = 'update-badge';
    badge.className = 'upd-badge';
    badge.href = '#/changelog';
    badge.textContent = t('upd.badge');
    badge.title = t('upd.badgeTitle', { date: fmtDay(upd.commitDate) });
    footer.appendChild(badge);
}

/**
 * The changelog, rendered from Markdown.
 *
 * A deliberately small subset — headings, lists, bold, code, links, and the
 * pipe tables some help articles use — because that is all they use and the GUI carries no dependencies. Text is
 * escaped before any of it is applied, so the file cannot inject markup into
 * the page whatever it contains.
 */
function renderMarkdown(src, commits = {}, repository = null, base = '') {
    // A bare (abc1234) becomes a link to the commit it names. The subject is put
    // in the tooltip, and a hash git does not know is left visibly dead rather
    // than linked into nothing — which is what a typo or a rebase produces.
    // `commits` is null when the program is running from an archive: there is no
    // git to ask, so nothing has been checked. A hash git denies is worth marking
    // dead — that is a typo or a rebase — but a hash nobody could ask about is
    // just a hash, and marking forty of them dead helps no one. Unchecked, they
    // link.
    const unchecked = commits === null;
    const refs = (text) => text.replace(/`([0-9a-f]{7,40})`|\(([0-9a-f]{7,40}(?:,\s*[0-9a-f]{7,40})*)\)/g, (whole, single, list) => {
        const parts = (single || list).split(/,\s*/).map(hash => {
            const known = commits?.[hash];
            const title = known
                ? `${known.subject}${known.date ? ' · ' + fmtDate(known.date) : ''}`
                : (unchecked ? t('ver.uncheckedCommit') : t('ver.unknownCommit'));
            if (!known && !unchecked) return `<span class="cm-ref dead" title="${esc(title)}">${esc(hash)}</span>`;
            if (!repository) return `<span class="cm-ref" title="${esc(title)}">${esc(hash)}</span>`;
            return `<a class="cm-ref" href="${esc(repository)}/commit/${esc(hash)}" target="_blank" rel="noopener" title="${esc(title)}">${esc(hash)}</a>`;
        });
        return `<span class="cm-refs">${parts.join(' ')}</span>`;
    });

    // Links are written for the repository — the help articles are read on
    // GitHub as well — so a relative one names a file beside the document, not a
    // path under this program's address. Copied into href as they stood, the
    // walkthrough's `../README.ru.md` asked the local server for /README.ru.md
    // and got "Cannot GET". `base` is where the document lives in the repository.
    //
    // Another help article opens here, as a page of this help. Any other file
    // opens on GitHub. An address with a scheme is left as it is. Both label and
    // href arrive escaped, since the whole line was, and stay that way.
    const link = (label, href) => {
        const article = /^(?:\.\/)?([A-Z]+)\.[a-z]{2}\.md(?:#.*)?$/.exec(href);
        if (base === 'docs/' && article) return `<a href="#/help/${article[1].toLowerCase()}">${label}</a>`;
        if (/^[a-z][a-z\d+.-]*:|^[#/]/i.test(href)) return `<a href="${href}" target="_blank" rel="noopener">${label}</a>`;
        const [pathPart, fragment] = href.split(/(?=#)/);
        const parts = [];
        for (const seg of (base + pathPart).split('/')) {
            if (seg === '..') { if (!parts.pop()) return label; }   // climbs out of the repository
            else if (seg && seg !== '.') parts.push(seg);
        }
        // Nowhere to send it: better plain words than a link that fails.
        if (!repository || !parts.length) return label;
        return `<a href="${esc(repository)}/blob/HEAD/${parts.join('/')}${fragment || ''}" target="_blank" rel="noopener">${label}</a>`;
    };

    const inline = s => refs(esc(s))
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => link(label, href));

    // Paragraphs and bullets are buffered rather than emitted line by line: the
    // file is hard-wrapped at 80 columns, so a line break inside one is where
    // the text was folded, not where it ends. Buffering also means the inline
    // pass sees whole sentences, so bold or code spanning a fold still works.
    const out = [];
    let list = null, item = null, para = [], quote = null, fence = null, table = null;
    const flushItem = () => { if (item !== null) { out.push(`<li>${inline(item)}</li>`); item = null; } };
    const closeList = () => { flushItem(); if (list) { out.push(`</${list}>`); list = null; } };
    const flushPara = () => { if (para.length) { out.push(`<p>${inline(para.join(' '))}</p>`); para = []; } };
    // A quotation is a document of its own, so it is rendered as one: what is
    // inside a "> " block on the walkthrough's pages is whole paragraphs, and
    // sometimes a list.
    const flushQuote = () => {
        if (!quote) return;
        out.push(`<blockquote>${renderMarkdown(quote.join('\n'), commits, repository, base)}</blockquote>`);
        quote = null;
    };
    // A pipe table: a header row, a |---| rule, then rows. Without the rule the
    // lines were never a table and are read as the text they are.
    const cells = row => row.replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
    const flushTable = () => {
        if (!table) return;
        const rows = table;
        table = null;
        if (rows.length < 2 || !/^\|?\s*:?-{3,}/.test(rows[1])) { para.push(...rows); flushPara(); return; }
        const head = cells(rows[0]).map(c => `<th>${inline(c)}</th>`).join('');
        const body = rows.slice(2).map(r => `<tr>${cells(r).map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('');
        out.push(`<table class="md-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`);
    };

    for (const raw of String(src).split('\n')) {
        const line = raw.trim();

        // A fenced block is copied out as it stands — it is a command somebody
        // will type, and the inline pass would eat the very marks that matter.
        const fenced = line.match(/^```/);
        if (fence) {
            if (fenced) { out.push(`<pre class="md-code">${esc(fence.join('\n'))}</pre>`); fence = null; }
            else fence.push(raw);
            continue;
        }
        if (fenced) { flushPara(); closeList(); flushQuote(); flushTable(); fence = []; continue; }

        if (line.startsWith('|')) { flushPara(); closeList(); flushQuote(); (table ||= []).push(line); continue; }
        flushTable();

        const quoted = line.match(/^>\s?(.*)$/);
        if (quoted) { flushPara(); closeList(); (quote ||= []).push(quoted[1]); continue; }
        flushQuote();

        if (!line) { flushPara(); closeList(); continue; }

        const heading = line.match(/^(#{1,4})\s+(.*)$/);
        if (heading) {
            flushPara(); closeList();
            const level = Math.min(heading[1].length + 1, 5);   // "# Changelog" is the page title
            out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
            continue;
        }

        if (/^-{3,}$/.test(line)) { flushPara(); closeList(); out.push('<hr>'); continue; }

        // Numbered steps as well as bullets: a walkthrough is a sequence, and
        // "1." read as ordinary text glued every step of it into one paragraph.
        const bullet = line.match(/^[-*]\s+(.*)$/);
        const ordered = line.match(/^\d{1,3}\.\s+(.*)$/);
        if (bullet || ordered) {
            const want = bullet ? 'ul' : 'ol';
            flushPara();
            if (list && list !== want) closeList(); else flushItem();
            if (!list) { out.push(`<${want}>`); list = want; }
            item = (bullet || ordered)[1];
            continue;
        }

        // An indented line under an item continues it.
        if (item !== null && /^\s+\S/.test(raw)) { item += ' ' + line; continue; }

        closeList();
        para.push(line);
    }
    flushPara();
    closeList();
    flushQuote();
    flushTable();
    if (fence) out.push(`<pre class="md-code">${esc(fence.join('\n'))}</pre>`);
    return out.join('\n');
}

/**
 * A help article, rendered with the same markdown pass the changelog uses.
 *
 * No commit links to resolve here, so it is given none — the renderer turns a
 * bare hex word into a dead reference when git does not know it, and an article
 * has no business producing those.
 */
async function renderHelp(topic) {
    app.innerHTML = `<div class="loading">${esc(t('common.loading'))}</div>`;
    const lang = encodeURIComponent(i18n.getLang());
    try {
        if (!topic) {
            setCrumbs(`${crumbHome()} / ${esc(t('help.crumb'))}`);
            const { topics } = await api(`/api/help?lang=${lang}`);
            app.innerHTML = `<div class="changelog">
                <h2>${esc(t('help.indexHeading'))}</h2>
                <p>${esc(t('help.indexLead'))}</p>
                <ul class="help-index">${topics.map(x =>
                    `<li><a href="#/help/${esc(x.topic)}">${esc(x.title || x.topic)}</a></li>`).join('')}</ul>
            </div>`;
            window.scrollTo(0, 0);
            return;
        }

        const { text, lang: got, requested, topics, repository } = await api(`/api/help?topic=${encodeURIComponent(topic)}&lang=${lang}`);
        const here = topics.findIndex(x => x.topic === topic);
        const title = here >= 0 ? topics[here].title : '';
        setCrumbs(`${crumbHome()} / <a href="#/help">${esc(t('help.crumb'))}</a> / ${esc(title || topic)}`);
        const note = got !== requested ? `<div class="rv-bar">${esc(t('ver.noTranslation'))}</div>` : '';
        // The next screen, because these were written to be read in an order and
        // a reader who finishes one has no way of knowing there is an order.
        const next = here >= 0 && here + 1 < topics.length ? topics[here + 1] : null;
        const onward = next
            ? `<p class="help-next"><a href="#/help/${esc(next.topic)}">${esc(t('help.next', { title: next.title }))}</a></p>`
            : `<p class="help-next"><a href="#/help">${esc(t('help.backToIndex'))}</a></p>`;
        app.innerHTML = `<div class="changelog">${note}${renderMarkdown(text, {}, repository, 'docs/')}${onward}</div>`;
        window.scrollTo(0, 0);
    } catch (e) {
        app.innerHTML = `<div class="loading">${esc(t('common.error', { msg: e.message }))}</div>`;
    }
}

/** The help button a screen carries, pointing at its own article. */
function helpLink(topic) {
    return `<a class="btn" href="#/help/${topic}" title="${esc(t('help.screenTitle'))}">${esc(t('help.link'))}</a>`;
}

async function renderChangelog() {
    setCrumbs(`${crumbHome()} / ${esc(t('ver.changelog'))}`);
    app.innerHTML = `<div class="loading">${esc(t('common.loading'))}</div>`;
    try {
        // Switching the interface language re-runs the router, so the page
        // follows it without needing to know that it did.
        const { text, lang, requested, commits, repository } = await api(`/api/changelog?lang=${encodeURIComponent(i18n.getLang())}`);
        const note = lang !== requested
            ? `<div class="rv-bar">${esc(t('ver.noTranslation'))}</div>`
            : '';
        // The list below stops at the build being run, so on an installation
        // that has fallen behind it is a changelog with its end cut off. The
        // bar says where the end is, and points at the rest of it: what the
        // commits themselves say, on the repository, and how to get it.
        const upd = await updateInfo();
        const bar = upd.available
            ? `<div class="rv-bar upd-bar">
                <span>${esc(t('upd.bar', { mine: fmtDay(upd.mineDate), theirs: fmtDay(upd.commitDate) }))}</span>
                <a href="${esc(upd.whatsNew)}" target="_blank" rel="noopener">${esc(t('upd.whatsNew'))}</a>
                <a href="#/help/guide">${esc(t('upd.how'))}</a>
               </div>`
            : '';
        app.innerHTML = `<div class="changelog">${note}${bar}${renderMarkdown(text, commits === undefined ? {} : commits, repository)}</div>`;
    } catch (e) {
        app.innerHTML = `<div class="loading">${esc(t('common.error', { msg: e.message }))}</div>`;
    }
}

// ============================================================
// Dashboard
// ============================================================

async function renderDashboard() {
    setCrumbs(esc(t('nav.projects')));
    app.innerHTML = `<div class="loading">${esc(t('common.loading'))}</div>`;

    let data;
    try { data = await api('/api/projects'); }
    catch (e) { app.innerHTML = `<div class="loading">${esc(t('common.error', { msg: e.message }))}</div>`; return; }

    const projectCards = data.projects.map(p => {
        if (p.error) {
            return `<div class="card"><div class="title">${esc(p.prefix)}</div>
                <div class="meta">${esc(t('dash.stateReadError', { msg: p.error }))}</div></div>`;
        }
        const total = p.total || 1;
        const pct = s => (100 * (p.statuses[s] || 0) / total).toFixed(1);
        return `
        <div class="card">
            <div class="title">${esc(p.prefix)}
                ${p.running ? `<span class="badge b-running">${esc(t('dash.running'))}</span>` : ''}
            </div>
            <div class="meta">${esc(t('dash.meta', { date: fmtDate(p.metadata.updatedAt), chunks: p.total, glossary: p.glossaryCount ?? '—' }))}</div>
            <div class="progress">
                <div class="p-success" style="width:${pct('success')}%"></div>
                <div class="p-best_effort" style="width:${pct('best_effort')}%"></div>
                <div class="p-blocked" style="width:${pct('blocked')}%"></div>
                <div class="p-in_progress" style="width:${pct('in_progress')}%"></div>
            </div>
            <div class="badges">
                <span class="badge b-success" title="${esc(t('dash.successTitle'))}">✓ ${p.statuses.success}</span>
                <span class="badge b-best_effort" title="${esc(t('dash.bestEffortTitle'))}">~ ${p.statuses.best_effort}</span>
                ${p.statuses.blocked ? `<span class="badge b-blocked" title="${esc(t('dash.blockedTitle'))}">⛔ ${p.statuses.blocked}</span>` : ''}
                <span class="badge" title="${esc(t('dash.pendingTitle'))}">⏳ ${p.statuses.pending + p.statuses.in_progress}</span>
                <span class="badge" title="${esc(t('dash.extractedTitle'))}">${esc(t('dash.extracted', { done: p.extracted, total: p.total }))}</span>
            </div>
            ${p.metadata?.usage?.totalCalls ? `<div class="meta usage-line" title="${esc(t('usage.cardTitle'))}">⚡ ${esc(t('usage.cardLine', { calls: fmtNum(p.metadata.usage.totalCalls), tokens: fmtNum(p.metadata.usage.totalTokens) }))}</div>` : ''}
            <div class="row">
                <a class="btn" href="#/monitor/${encodeURIComponent(p.prefix)}">${esc(t('dash.monitor'))}</a>
                <a class="btn" href="#/glossary/${encodeURIComponent(p.prefix)}">${esc(t('dash.glossary'))}</a>
                ${p.passport && !p.passport.broken ? `<a class="btn" href="#/passport/${encodeURIComponent(p.prefix)}">${esc(t('dash.passport'))}</a>` : ''}
                <button class="btn" data-clone="${esc(p.prefix)}">${esc(t('dash.cloneLang'))}</button>
                <button class="btn danger" data-delete="${esc(p.prefix)}">${esc(t('dash.delete'))}</button>
            </div>
        </div>`;
    }).join('');

    const newBookCards = data.newBooks.map(b => `
        <div class="card">
            <div class="title">📄 ${esc(b.prefix)}</div>
            <div class="meta">${esc(t('dash.notCreated', { file: b.file }))}</div>
            <div class="row">
                <a class="btn primary" href="#/monitor/${encodeURIComponent(b.prefix)}">${esc(t('dash.openMonitor'))}</a>
            </div>
        </div>`).join('');

    app.innerHTML = `
        <h2>${esc(t('nav.projects'))}</h2>
        <div class="row" style="margin-bottom:14px">
            <button id="upload-btn" class="btn primary">${esc(t('dash.upload'))}</button>
            <input id="upload-input" type="file" accept=".txt,text/plain" hidden>
            <span class="spacer"></span>
            ${helpLink('projects')}
        </div>
        ${projectCards ? `<div class="cards">${projectCards}</div>` : `<p class="loading">${esc(t('dash.noProjects'))}</p>`}
        ${newBookCards ? `<h3>${esc(t('dash.newBooks'))}</h3><div class="cards">${newBookCards}</div>` : ''}
    `;

    const uploadInput = app.querySelector('#upload-input');
    app.querySelector('#upload-btn').addEventListener('click', () => uploadInput.click());
    uploadInput.addEventListener('change', async () => {
        const file = uploadInput.files[0];
        if (!file) return;
        try {
            // Raw body instead of multipart — see POST /api/upload on the server.
            const r = await fetch(`/api/upload?name=${encodeURIComponent(file.name)}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/octet-stream' },
                body: file
            });
            const data = await r.json().catch(() => ({}));
            if (!r.ok) {
                const localized = data.code ? t(`upload.err.${data.code}`) : null;
                throw new Error((localized && localized !== `upload.err.${data.code}` ? localized : data.error) || `HTTP ${r.status}`);
            }
            if (data.encoding !== 'utf-8') toast(t('dash.uploadRecoded', { encoding: data.encoding }), 'ok');
            toast(t('dash.uploadDone', { prefix: data.prefix }), 'ok');
            location.hash = `#/monitor/${encodeURIComponent(data.prefix)}`;
        } catch (e) {
            toast(e.message, 'error');
        } finally {
            uploadInput.value = '';
        }
    });

    app.querySelectorAll('[data-clone]').forEach(btn => btn.addEventListener('click', async () => {
        const prefix = btn.dataset.clone;
        const language = prompt(t('dash.clonePromptLang'));
        if (!language || !language.trim()) return;
        const suffix = prompt(t('dash.clonePromptSuffix'));
        if (!suffix || !suffix.trim()) return;
        try {
            const r = await api(`/api/projects/${encodeURIComponent(prefix)}/clone`, {
                method: 'POST', body: { language: language.trim(), suffix: suffix.trim() }
            });
            toast(t('dash.cloneDone', { prefix: r.prefix }), 'ok');
            location.hash = `#/monitor/${encodeURIComponent(r.prefix)}`;
        } catch (err) {
            toast(err.message, 'error');
        }
    }));

    app.querySelectorAll('[data-delete]').forEach(btn => btn.addEventListener('click', async () => {
        const prefix = btn.dataset.delete;
        if (!confirm(t('dash.deleteConfirm', { prefix }))) return;
        try {
            await api(`/api/projects/${encodeURIComponent(prefix)}/delete`, { method: 'POST' });
            toast(t('dash.deleteDone', { prefix }), 'ok');
            renderDashboard();
        } catch (err) {
            toast(err.message, 'error');
        }
    }));
}

// ============================================================
// Glossary editor
// ============================================================

// ============================================================
// Carrying a whole-book call by hand
// ============================================================

/**
 * The box that hands a prompt over and takes an answer back.
 *
 * One component for all three calls — the passport, the glossary review and the
 * review of the finished translation — because what differs between them is
 * which halves run, not how a person carries the middle.
 */
/** The build button, what it reports, and the box the answer is pasted into. */
function manualCallControls(variants) {
    return `<div class="rev-head" style="margin:10px 0">
            ${variants ? `<label class="cfg-freeonly"><input type="checkbox" data-bc="bilingual"> ${esc(t('rev.withOriginal'))}</label>` : ''}
            <button data-bc="build">${esc(t('rev.build'))}</button>
            <span data-bc="built" class="cfg-hint"></span>
        </div>
        <div data-bc="answer" hidden>
            <div class="cfg-hint">${esc(t('rev.pasteHint'))}</div>
            <input type="text" data-bc="model" placeholder="${esc(t('rev.modelPlaceholder'))}" style="margin:8px 0;max-width:280px">
            <textarea data-bc="text" rows="6" style="width:100%" placeholder="${esc(t('rev.pastePlaceholder'))}"></textarea>
            <button data-bc="accept" class="primary" style="margin-top:8px">${esc(t('rev.acceptAnswer'))}</button>
            <!-- A refusal here is a thing to work from: which line to open, what
                 is wrong with it, and the parser's own words to search for. It
                 used to be a toast — four seconds, unselectable, gone before a
                 line number could be read, let alone copied. -->
            <div data-bc="err" class="bc-error" hidden></div>
        </div>`;
}

/** Folded away on the monitor, where the pipeline is the thing being looked at. */
function manualCallBox(kind, { variants = false, open = false } = {}) {
    return `<details class="usage-details bookcall" data-kind="${kind}"${open ? ' open' : ''}>
        <summary>${esc(t('rev.manualHeadingFor', { stage: t(STAGE_LABEL[BOOK_STAGE_OF[kind]] || 'rev.heading') }))}</summary>
        <div class="cfg-hint">${esc(t('rev.manualWhy'))}</div>
        ${manualCallControls(variants)}
    </details>`;
}

/**
 * A whole-book call as a thing of its own, for the pages that have no pipeline.
 *
 * On the monitor the API route is the pipeline's Start button and the manual one
 * sits beside it. The glossary and the passport have neither, so both routes are
 * gathered here: the same two doors, in a block that says which call it is and
 * what pressing either will do.
 */
function bookCallCard(kind, { variants = false, runId = '' } = {}) {
    const stage = t(STAGE_LABEL[BOOK_STAGE_OF[kind]] || 'rev.heading');
    // `runId` hands the API button to a page that already knows how to run this
    // call — the glossary watches the job and refreshes itself without sending
    // anybody to the monitor and back, which is the whole point of running it
    // from there. Pages with no such machinery get the shared handler.
    const run = runId
        ? `<button id="${runId}" class="primary"></button><span id="${runId}-note" class="ask-note"></span>`
        : `<button data-bc="run" class="primary">${esc(t('bc.run'))}</button>`;
    return `<div class="card bookcall bookcall-card" data-kind="${kind}">
        <div class="title">${esc(t('bc.heading', { stage }))}</div>
        <div class="cfg-hint">${esc(t('bc.purpose.' + kind))}</div>
        <div class="rev-head" style="margin:10px 0">${run}</div>
        <div class="bc-manual">
            <div class="cfg-hint">${esc(t('rev.manualWhy'))}</div>
            ${manualCallControls(variants)}
        </div>
    </div>`;
}

/**
 * Wire every box on the page. Called after each render, so the listeners belong
 * to the elements now on screen.
 *
 * The fingerprint lives on the box for as long as the page does. Without it the
 * answer is still taken — a person who reloaded has already spent the call — but
 * nothing then notices that they edited three chunks in between and the quotes
 * have moved.
 */
function wireBookCalls(prefix, onDone) {
    // The API route, where the card carries it. On the monitor this button does
    // not exist — there the pipeline's Start is the same door.
    document.querySelectorAll('.bookcall-card [data-bc="run"]').forEach(btn => {
        if (btn.dataset.wired) return;
        btn.dataset.wired = '1';
        const card = btn.closest('.bookcall');
        const stage = BOOK_STAGE_OF[card.dataset.kind];
        btn.addEventListener('click', async () => {
            btn.disabled = true;
            try {
                const res = await api('/api/run', { method: 'POST', body: { prefix, stage } });
                if (res && res.tooLarge) {
                    // The other door is in this very card, so it is pointed at
                    // rather than explained.
                    toast(t('mon.tooLargeForApi', {
                        stage: t(STAGE_LABEL[stage]), tokens: fmtNum(res.tokens), budget: fmtNum(res.budget),
                    }), 'error');
                    card.querySelector('[data-bc="build"]')?.focus();
                } else {
                    toast(t('bc.started'), 'ok');
                }
            } catch (e) {
                toast(e.message, 'error');
            }
            btn.disabled = false;
        });
    });

    document.querySelectorAll('.bookcall').forEach(box => {
        if (box.dataset.wired) return;
        box.dataset.wired = '1';
        const kind = box.dataset.kind;
        const q = (name) => box.querySelector(`[data-bc="${name}"]`);
        const url = (extra = '') =>
            `/api/projects/${encodeURIComponent(prefix)}/book-call/${kind}/prompt?original=${box.dataset.bilingual === '1' ? 1 : 0}${extra}`;

        q('build').addEventListener('click', async () => {
            box.dataset.bilingual = q('bilingual')?.checked ? '1' : '0';
            const built = q('built');
            q('build').disabled = true;
            built.textContent = t('rev.building');
            try {
                const res = await api(url());
                box.dataset.fingerprint = res.fingerprint;
                const mb = (res.chars / 1048576).toFixed(2);
                built.innerHTML = esc(t('rev.builtInfo', { tokens: fmtNum(res.tokens.total), mb }))
                    + ` <a class="btn" href="${url('&download=1')}">${esc(t('rev.download'))}</a>`
                    + ` <button data-bc="copy">${esc(t('rev.copy'))}</button>`;
                q('copy').addEventListener('click', async (e) => {
                    try {
                        await navigator.clipboard.writeText(res.text);
                        e.target.textContent = t('rev.copied');
                    } catch { toast(t('rev.copyFailed'), 'error'); }
                });
                q('answer').hidden = false;
                (res.warnings || []).forEach(w => toast(w, 'error'));
            } catch (e) {
                built.textContent = '';
                toast(t('common.error', { msg: e.message }), 'error');
            }
            q('build').disabled = false;
        });

        /**
         * Show a refusal where the answer is, and keep it there.
         *
         * A broken paste is repaired by a person with a text editor open, so the
         * panel says the line, the column and the line itself, and for the break
         * that happens most — a paragraph the model left without a field name —
         * what to do about it. The parser's own sentence stays at the bottom:
         * it is what a search engine understands.
         */
        function showError(err) {
            const box = q('err');
            const d = err?.data || {};
            const parts = [];
            if (d.code === 'bad_json') {
                parts.push(`<div class="bc-error-head">${esc(t('rev.err.badJson'))}</div>`);
                if (d.line) parts.push(`<div>${esc(t('rev.err.at', { line: d.line, column: d.column }))}</div>`);
                if (d.excerpt) parts.push(`<pre class="bc-error-line">${esc(d.excerpt)}</pre>`);
                if (d.hint === 'bare_string') parts.push(`<div>${esc(t('rev.err.hint.bareString'))}</div>`);
                parts.push(`<div class="bc-error-raw">${esc(err.message)}</div>`);
            } else if (d.code === 'no_json') {
                parts.push(`<div class="bc-error-head">${esc(t('rev.err.noJson'))}</div>`);
                parts.push(`<div class="bc-error-raw">${esc(err.message)}</div>`);
            } else {
                parts.push(`<div class="bc-error-head">${esc(err.message)}</div>`);
            }
            box.innerHTML = `<button class="bc-error-close" data-bc="err-close" title="${esc(t('rev.err.close'))}">✕</button>${parts.join('')}`;
            box.hidden = false;
        }

        q('err').addEventListener('click', (e) => {
            if (e.target.closest('[data-bc="err-close"]')) q('err').hidden = true;
        });

        q('accept').addEventListener('click', async (e) => {
            const text = q('text').value;
            if (!text.trim()) return;
            e.target.disabled = true;
            q('err').hidden = true;
            try {
                const res = await api(`/api/projects/${encodeURIComponent(prefix)}/book-call/${kind}/answer`, {
                    method: 'POST',
                    body: {
                        answer: text,
                        model: q('model').value,
                        fingerprint: box.dataset.fingerprint,
                        withOriginal: box.dataset.bilingual === '1',
                    },
                });
                toast(res.findings != null
                    ? t('rev.answerTaken', { n: res.findings, returned: res.returned })
                    : t('rev.answerTakenPlain'), 'ok');
                q('text').value = '';
                if (onDone) onDone();
            } catch (err) {
                showError(err);
            }
            e.target.disabled = false;
        });
    });
}


async function renderGlossary(prefix) {
    setCrumbs(`${crumbHome()} / ${crumbBook(prefix)} / ${esc(t('gloss.heading'))}`);
    app.innerHTML = `<div class="loading">${esc(t('common.loading'))}</div>`;

    let terms, counts, findings, forms, people, noteLimit, review, estimate, running, bookModel, unconfirmed;
    try {
        const data = await api(`/api/projects/${encodeURIComponent(prefix)}/glossary`);
        terms = data.terms;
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
        findings.reduce((n, f) => n + (f || []).filter(isModel).length, 0) + (review?.additions?.length || 0);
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
            ${helpLink('glossary')}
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
        <div id="g-review"></div>
        <div id="g-bookcall">${bookCallCard('glossary', { runId: 'g-ask' })}</div>
        <table class="glossary">
            <thead><tr>
                <th style="width:22%">${esc(t('gloss.colOriginal'))}</th>
                <th style="width:22%">${esc(t('gloss.colTranslation'))}</th>
                <th style="width:10%">${esc(t('gloss.colType'))}</th>
                <th style="width:8%">${esc(t('gloss.colGender'))}</th>
                <th>${esc(t('gloss.colNotes'))}</th>
                <th style="width:60px" title="${esc(t('gloss.colCountTitle'))}">#</th>
                <th style="width:40px"></th>
            </tr></thead>
            <tbody id="g-body"></tbody>
        </table>
    `;

    const tbody = document.getElementById('g-body');
    const dirtyEl = document.getElementById('g-dirty');
    const countEl = document.getElementById('g-count');

    function markDirty() { dirty = true; dirtyEl.hidden = false; updateAsk(); }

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
        const btn = document.getElementById('g-ask');
        if (!btn) return;
        const { ok, why } = askState();
        btn.disabled = !ok;
        btn.title = why;
        btn.textContent = asking ? t('gloss.askRunning') : t('gloss.ask');
        const note = document.getElementById('g-ask-note');
        if (note) note.textContent = ok || asking ? '' : why;
        // Over budget the API route is not the only one left: the manual button
        // is in the same card, and saying "too big" without pointing at it would
        // be a dead end where there is a door.
        const manual = btn.closest('.bookcall')?.querySelector('[data-bc="build"]');
        if (manual) manual.classList.toggle('primary', !ok && !asking);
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

        countEl.textContent = `${rows.length} / ${terms.length}`;

        // The same list drawn again after an edit keeps as many rows as had
        // been scrolled through, so the page does not jump; another filter,
        // search or order starts from the top.
        const key = [rowFilter, rowSort, q].join('\u0001');
        const shown = Math.min(rows.length, key === view.key ? Math.max(view.shown, ROWS_AT_ONCE) : ROWS_AT_ONCE);
        view = { key, rows, shown };
        tbody.innerHTML = rows.slice(0, shown).map(rowHtml).join('') + moreRow();
        watchMore();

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

    // A model finding gets its own row under the entry rather than a tooltip:
    // it carries a quote from the book, and the quote is the whole reason to
    // believe it. Hiding the evidence behind a hover would defeat the contract
    // that produced it.
    function reviewRow(m, idx, mi) {
        const fix = m.fix
            ? Object.entries(m.fix).map(([f, v]) => `<span class="rv-field">${esc(f)}</span> ${esc(String(v))}`).join('<br>')
            : '';
        const buttons = [];
        if (m.action === 'edit' && m.fix) buttons.push(`<button data-apply="${idx}:${mi}">${esc(t('gloss.rvApply'))}</button>`);
        if (m.action === 'remove') buttons.push(`<button class="danger" data-del="${idx}">${esc(t('gloss.rvRemove'))}</button>`);
        if (m.action === 'merge') buttons.push(`<button data-find="${esc(m.mergeInto || '')}">${esc(t('gloss.rvFind'))}</button>`);
        if (m.action === 'link') {
            buttons.push(`<button data-rvlink="${idx}:${mi}">${esc(t('gloss.rvLink'))}</button>`);
            buttons.push(`<button data-rvcard="${idx}:${mi}" title="${esc(t('gloss.rvCardTitle'))}">${esc(t('gloss.rvCard'))}</button>`);
        }
        buttons.push(`<button data-dismiss="${idx}:${mi}" data-key="${esc(m.key || '')}" title="${esc(t('gloss.rvDismissTitle'))}">${esc(t('gloss.rvDismiss'))}</button>`);

        return `<tr class="rv-row"><td colspan="7">
            <div class="rv-head"><span class="rv-action rv-${esc(m.action)}">${esc(t('gloss.rv.' + m.action))}</span>
                ${fromTranslation(m)}${esc(m.detail)}${m.mergeInto ? ` → <b>${esc(m.mergeInto)}</b>` : ''}${m.linkTo ? ` = <b>${esc(m.linkTo)}</b>` : ''}</div>
            <div class="rv-quote">${esc(m.quote)}</div>
            ${fix ? `<div class="rv-fix">${fix}</div>` : ''}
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
                ${anyLinked ? `<button data-punlink="${gi}">${esc(t('gloss.pcUnlink'))}</button>` : ''}
                <button class="primary" data-papply="${gi}">${esc(t('gloss.pcApply'))}</button>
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

    function applyCard(gi) {
        const g = people[gi];
        const st = cardState(g);
        const idxs = groupIdx(g).filter(i => terms[i]);
        const head = terms[st.prime];
        const inGroup = i => linkOf(terms[i].notes) !== null && !linkedElsewhere(terms[i], idxs);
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
        markDirty();
        renderFilter();
        renderRows();
        toast(t('gloss.pcApplied', { name: trimmed(head.original) }), 'ok');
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
        const hidden = review.hidden
            ? ` ${esc(t('gloss.rvHidden', { n: review.hidden }))} <a href="#" id="rv-restore">${esc(t('gloss.rvRestore'))}</a>`
            : '';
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
            ? ` <button id="rv-accept-all" class="primary" title="${esc(t('gloss.rvAcceptAllTitle'))}">${esc(t('gloss.rvAcceptAll', { n: all.count }))}</button>` : '';
        // Which call these findings came from: the review, the check against an
        // earlier book, or the pruning all leave them in the same place.
        const barKey = { reference: 'gloss.rvBarReference', prune: 'gloss.rvBarPrune' }[review.source] || 'gloss.rvBar';
        const head = gradeLine + `<div class="rv-bar">${esc(t(barKey, {
            n: countOutstanding(), total: review.total, model: review.model || '—', when, reference: review.reference || '—' }))}${hidden}${acceptAll}</div>`;
        const adds = (review.additions || []).map((a, i) => `
            <div class="rv-add">
                <div class="rv-head"><span class="rv-action rv-add-tag">${esc(t('gloss.rv.add'))}</span>
                    ${fromTranslation(a)}<b>${esc(a.fix?.original || '')}</b> → ${esc(a.fix?.translation || '')} — ${esc(a.problem)}</div>
                <div class="rv-quote">${esc(a.quote)}</div>
                <div class="rv-acts"><button data-add="${i}">${esc(t('gloss.rvAdd'))}</button>
                    <button data-dismiss-add="${i}" data-key="${esc(a.key || '')}" title="${esc(t('gloss.rvDismissTitle'))}">${esc(t('gloss.rvDismiss'))}</button></div>
            </div>`).join('');
        box.innerHTML = head + (adds ? `<div class="rv-adds">${adds}</div>` : '');
    }

    // Every proposal that can be taken without a judgement only a person can
    // make. Left for a person: a merge, which has no single right result, and a
    // link where both entries carry a note of their own — taking it would drop
    // the clone's note, and the one-by-one button asks before it does.
    function acceptable() {
        const edits = [], removes = [], links = [];
        let manual = 0;
        findings.forEach((list, idx) => {
            for (const m of (list || []).filter(isModel)) {
                if (m.action === 'edit' && m.fix) edits.push([idx, m]);
                else if (m.action === 'remove') removes.push([idx, m]);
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

    function acceptAll() {
        const all = acceptable();
        if (!all.count) return;
        if (!confirm(t('gloss.rvAcceptAllConfirm', {
            edit: all.edits.length, link: all.links.length, remove: all.removes.length, add: all.adds.length, manual: all.manual,
        }))) return;
        for (const [idx, m] of all.edits) {
            Object.assign(terms[idx], m.fix, { checked: true });
            findings[idx] = findings[idx].filter(x => x !== m);
        }
        for (const [idx, m] of all.links) {
            const term = terms[idx];
            const head = terms.find(x => trimmed(x.original) === trimmed(m.linkTo));
            const note = linkOf(term.notes) === null ? trimmed(term.notes) : '';
            if (head && note && !trimmed(head.notes)) head.notes = note;
            if (head && !head.gender && term.gender) head.gender = term.gender;
            term.notes = `= ${trimmed(m.linkTo)}`;
            term.checked = true;
            findings[idx] = findings[idx].filter(x => x !== m && !isHint(x));
        }
        // From the bottom up, so the indices still to come stay right.
        for (const idx of [...all.removes].sort((a, b) => b - a)) {
            terms.splice(idx, 1);
            counts.splice(idx, 1);
            findings.splice(idx, 1);
            reindexPeople(i => (i === idx ? -1 : i > idx ? i - 1 : i));
        }
        // Last: each one moves every row down by one.
        for (const a of [...all.adds].reverse()) {
            terms.unshift({
                original: a.fix.original, translation: a.fix.translation || '',
                type: a.fix.type || 'name', gender: a.fix.gender || null, notes: a.fix.notes || '',
            });
            counts.unshift(null);
            findings.unshift([]);
            reindexPeople(j => j + 1);
        }
        review.additions = (review.additions || []).filter(a => !all.adds.includes(a));
        markDirty();
        renderFilter();
        renderReview();
        renderRows();
        toast(t('gloss.rvAcceptedAll', { n: all.count }), 'ok');
    }

    document.getElementById('g-review').addEventListener('click', async (e) => {
        if (e.target.id === 'rv-accept-all') { acceptAll(); return; }
        if (e.target.id === 'rv-restore') {
            e.preventDefault();
            await dismissFinding(null, true);
            await reloadReview();
            return;
        }
        const skip = e.target.dataset.dismissAdd;
        if (skip !== undefined) {
            dismissFinding(e.target.dataset.key || review.additions[+skip]?.key);
            review.additions.splice(+skip, 1);
            review.hidden = (review.hidden || 0) + 1;
            renderReview();
            return;
        }

        const i = e.target.dataset.add;
        if (i === undefined) return;
        const a = review.additions[+i];
        if (!a?.fix?.original) return;
        terms.unshift({
            original: a.fix.original, translation: a.fix.translation || '',
            type: a.fix.type || 'name', gender: a.fix.gender || null, notes: a.fix.notes || '',
        });
        counts.unshift(null);
        findings.unshift([]);
        reindexPeople(j => j + 1);
        review.additions.splice(+i, 1);
        markDirty();
        renderReview();
        renderRows();
    });

    // Dismissal is a decision about the finding, not about the glossary, so it
    // is written straight away rather than waiting for Save — there is nothing
    // in the glossary for Save to write.
    async function dismissFinding(key, restoreAll = false) {
        try {
            await api(`/api/projects/${encodeURIComponent(prefix)}/glossary-review/dismiss`,
                { method: 'POST', body: restoreAll ? { restoreAll: true } : { key } });
        } catch (err) {
            toast(t('gloss.rvDismissError', { msg: err.message }), 'error');
        }
    }

    // Re-read what the server now considers outstanding. Used after restoring
    // dismissals, where the answer cannot be worked out locally.
    async function reloadReview() {
        try {
            const fresh = await api(`/api/projects/${encodeURIComponent(prefix)}/glossary`);
            findings.length = 0; findings.push(...(fresh.findings || []));
            review = fresh.review || null;
            estimate = fresh.estimate || estimate;
            running = !!fresh.running;
            renderFilter();
            renderReview();
            renderRows();
            updateAsk();
        } catch { /* leave the screen as it is rather than blanking it */ }
    }

    wireBookCalls(prefix, () => renderGlossary(prefix));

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

    tbody.addEventListener('click', (e) => {
        const { del, apply, dismiss, find, pjoin, pllm, papply, punlink, rvlink, rvcard } = e.target.dataset;

        if (rvlink !== undefined) {
            const [idx, mi] = rvlink.split(':').map(Number);
            const m = (findings[idx] || []).filter(isModel)[mi];
            if (!m?.linkTo) return;
            const term = terms[idx];
            const head = terms.find(x => trimmed(x.original) === trimmed(m.linkTo));
            const note = linkOf(term.notes) === null ? trimmed(term.notes) : '';
            // The clone's note and gender become the prime's where the prime has
            // none — the model often keeps the entry with the thinner dossier.
            // Where both have a note, the clone's is shown before it goes: it
            // stops reaching the translator.
            if (head && note && !trimmed(head.notes)) head.notes = note;
            else if (note && !confirm(t('gloss.rvLinkConfirm', { note, prime: m.linkTo }))) return;
            if (head && !head.gender && term.gender) head.gender = term.gender;
            term.notes = `= ${trimmed(m.linkTo)}`;
            term.checked = true;
            findings[idx] = findings[idx].filter(x => x !== m && !isHint(x));
            markDirty();
            renderFilter();
            renderRows();
            return;
        }

        if (rvcard !== undefined) {
            const [idx, mi] = rvcard.split(':').map(Number);
            if (openCard && openCard.row === idx && openCard.mi === mi) { openCard = null; renderRows(); return; }
            openLinkCard(idx, mi);
            return;
        }

        if (papply !== undefined) { applyCard(+papply); return; }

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
            for (const i of idxs) {
                if (linkOf(terms[i].notes) !== null && !linkedElsewhere(terms[i], idxs)) terms[i].notes = '';
            }
            cards.delete(trimmed(terms[g.prime].original));
            markDirty();
            renderRows();
            return;
        }

        if (del !== undefined) {
            terms.splice(+del, 1);
            counts.splice(+del, 1);
            // Findings are indexed like the glossary, so they have to move with
            // it — otherwise every marker below a deleted row points one entry
            // too far down.
            findings.splice(+del, 1);
            reindexPeople(i => (i === +del ? -1 : i > +del ? i - 1 : i));
            markDirty();
            renderFilter();
            renderRows();
            return;
        }

        if (apply !== undefined) {
            const [idx, mi] = apply.split(':').map(Number);
            const m = (findings[idx] || []).filter(isModel)[mi];
            if (!m || !m.fix) return;
            // A person's decision on the entry: the next review leaves it be.
            Object.assign(terms[idx], m.fix, { checked: true });
            // The proposal has been taken; leaving it on screen would invite
            // clicking it again on a row that already says exactly that.
            findings[idx] = findings[idx].filter(x => x !== m);
            markDirty();
            renderFilter();
            renderRows();
            return;
        }

        if (dismiss !== undefined) {
            const [idx, mi] = dismiss.split(':').map(Number);
            const m = (findings[idx] || []).filter(isModel)[mi];
            if (!m) return;
            findings[idx] = findings[idx].filter(x => x !== m);
            if (review) review.hidden = (review.hidden || 0) + 1;
            dismissFinding(e.target.dataset.key || m.key);
            // Rejecting is a decision on the entry too, and a reworded finding
            // would slip past the dismissal, which matches by text. Not a
            // rejected removal: that says "keep it", not "it is right".
            if (m.action !== 'remove') {
                terms[idx].checked = true;
                markDirty();
            }
            renderFilter();
            renderReview();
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

    document.getElementById('g-ask')?.addEventListener('click', async () => {
        if (!askState().ok) return;
        const total = (estimate.bookTokens || 0) + (estimate.glossaryTokens || 0);
        if (!confirm(t('gloss.askConfirm', { n: fmtNum(total) }))) return;

        asking = true;
        updateAsk();
        try {
            await api('/api/run', { method: 'POST', body: { prefix, stage: 'glossary' } });
        } catch (e) {
            asking = false;
            updateAsk();
            toast(t('gloss.askError', { msg: e.message }), 'error');
            return;
        }
        toast(t('gloss.askStarted'), 'ok');
        watchAsk();
    });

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
            await reloadReview();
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
            await reloadReview();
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
            toast(t('gloss.saved', { count: r.count }), 'ok');
            // Re-read what the server now sees: occurrence counts and hygiene
            // findings are computed from the saved file against the source text,
            // so an edit only shows its effect after a round trip.
            try {
                const fresh = await api(`/api/projects/${encodeURIComponent(prefix)}/glossary`);
                terms.length = 0; terms.push(...fresh.terms);
                counts.length = 0; counts.push(...(fresh.counts || []));
                findings.length = 0; findings.push(...(fresh.findings || []));
                people = fresh.people || [];
                cards.clear();
                openCard = null;
                // Findings resolve against the saved glossary, so the ones just
                // acted on drop out here and the rest stay outstanding.
                review = fresh.review || null;
                estimate = fresh.estimate || estimate;
                running = !!fresh.running;
                renderFilter();
                renderReview();
                renderRows();
                updateAsk();
            } catch { /* the save itself succeeded; stale markers are not worth an error */ }
        } catch (e) {
            toast(t('gloss.saveError', { msg: e.message }), 'error');
        }
    });

    renderFilter();
    renderReview();
    renderRows();
    updateAsk();

    cleanup = () => {
        // The poll outlives the page otherwise, and would keep writing into
        // elements that no longer exist.
        for (const stop of cleanupTimers) stop();
        cleanupTimers.length = 0;
    };
    guardLeaving(() => dirty, t('gloss.leaveConfirm'));
}

// ============================================================
// The chat route on the monitor (docs/CHAT.*)
// ============================================================

/**
 * The monitor's steps for a book translated in one chat. Assessment and export
 * are the pipeline's own and keep their names; the rest run the chat tools.
 * The reference check and the pruning are not among them: they work on the
 * glossary and are run from its editor, in either mode.
 */
const CHAT_STAGES = new Set(['c.project', 'c.prep', 'c.batch', 'c.fix']);
Object.assign(STAGE_LABEL, {
    'c.project': 'chat.stepProject', 'c.prep': 'chat.stepPrep', 'c.reference': 'chat.stepReference',
    'c.prune': 'chat.stepPrune', 'c.batch': 'chat.stepBatch', 'c.fix': 'chat.stepFix',
});
/** The tool behind a step, which is also its folder of requests and answers. */
const CHAT_TOOL = { 'c.prep': 'prep', 'c.reference': 'reference', 'c.prune': 'prune', 'c.batch': 'batch', 'c.fix': 'batch' };

/** The step a running chat job belongs to, from its `tool.command`. */
function chatJobStep(job) {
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
function undecidedFindings(s) {
    const r = s?.translationReview;
    return r && !r.broken ? r.open.filter(f => !f.queued).length : 0;
}

/**
 * Everything the monitor shows of the chat route: its steps, what Start does on
 * each, and the card under the roadmap where a step's options are and where a
 * request is carried by hand.
 *
 * Start does the next thing the step needs — build the requests, send them,
 * apply the answers — and carries on to the one after while the page is open.
 * How they are sent is the tabs' business (delivery.js). By hand it stops at
 * the requests, and the card is where they go out and the answers come back,
 * written under the names the tools read, so the command line and the page can
 * take turns on one project.
 *
 * The glossary uses the same card for the reference check and the pruning,
 * with `anyMode` (it shows them whatever the book's mode) and `onJobStarted`
 * (it has no event stream and watches the job it started).
 *
 * @param {object} ctx  el, summary(), selected(), appendSeparator(), langInput, suffixInput, onChange(),
 *                      [anyMode], [onJobStarted()]
 */
function createChatRoute(prefix, ctx) {
    const P = encodeURIComponent(prefix);
    const el = ctx.el;
    let chat = null;   // GET /api/projects/:p/chat
    let chain = null;  // { stage, last } — what Start is carrying on through
    let agentRan = false;  // the job under way is agy's
    let quotaTimer = null; // the quota asked shortly after a turn agy carried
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
            size: num('ch-size'), turns: num('ch-turns'), newChat: box('ch-newchat'), sameChat: box('ch-samechat'), noSummary: box('ch-nosummary'),
            chatTokens: num('ch-chattokens'),
        };
    }

    function steps(s, pipelineSteps) {
        const total = s?.total || 0;
        const done = s ? s.statuses.success + s.statuses.best_effort : 0;
        const exch = x => x?.prompts?.length ? t('chat.answers', { n: answered(x), total: x.prompts.length }) : '—';
        const queued = queuedCount(s);
        const from = stage => pipelineSteps.find(st => st.stage === stage);
        return [
            { stage: 'c.project', spine: true, name: t('chat.stepProject'), sub: total ? t('chat.chunksN', { n: total }) : '—', done: total > 0 },
            { stage: 'c.prep', spine: true, name: t('chat.stepPrep'),
              sub: s?.glossaryCount ? t('mon.stepTermsCount', { n: s.glossaryCount }) : exch(chat?.prep), done: !!s?.glossaryCount },
            { stage: 'c.batch', spine: true, name: t('chat.stepBatch'), sub: total ? `${done}/${total}` : '—', done: total > 0 && done >= total },
            from('review'),
            { stage: 'c.fix', name: t('chat.stepFix'),
              sub: queued ? t('chat.queuedSub', { n: queuedChunks(s) }) : undecidedFindings(s) ? t('chat.undecidedSub', { n: undecidedFindings(s) }) : '—',
              done: !!s?.translationReview && !queued && !undecidedFindings(s) },
            from('export'),
        ].filter(Boolean);
    }

    /**
     * Several narrators tell the book in the first or second person, and nobody
     * has said who tells which chunk: every chunk is then "undetermined", and the
     * translator is told to avoid gendered forms around "I".
     */
    const mapMissing = (p) => p && !p.broken && p.kind !== 'nonfiction'
        && (p.person === 'first' || p.person === 'second') && p.characters > 1 && !p.spans;

    function recommend(s) {
        const total = s?.total || 0;
        if (!total) return { stage: 'c.project', text: t('chat.rec.project') };
        if (!s.glossaryCount) {
            const x = chat?.prep;
            return { stage: 'c.prep', text: t(!x?.prompts?.length ? 'chat.rec.prep' : allAnswered(x) ? 'chat.rec.prepApply' : 'chat.rec.prepAnswers') };
        }
        const queued = queuedCount(s);
        if (queued) return { stage: 'c.fix', text: t('chat.rec.fix', { n: queuedChunks(s) }) };
        const done = s.statuses.success + s.statuses.best_effort;
        // Start still translates: going on without the map is the person's call.
        if (done < total && mapMissing(s.passport)) {
            return { stage: 'c.batch', passport: true, text: t(done ? 'chat.rec.povMapLate' : 'chat.rec.povMap', { n: s.passport.characters }) };
        }
        if (done < total) return { stage: 'c.batch', text: t('chat.rec.batch', { done, total }) };
        if (undecidedFindings(s)) return { stage: null, findings: true, text: t('rec.findingsOpen', { n: undecidedFindings(s) }) };
        return { stage: 'export', text: t('rec.allDone') };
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

    /** The chat in use, while it is one that agy or an API held: no web console has it. */
    const heldElsewhere = () => {
        const b = chat?.batch;
        return b?.epoch && !b.chat.closed && b.chat.via !== 'manual' ? b : null;
    };

    /** A turn to carry by hand. One for a chat no console has can only open a new one. */
    function handTurn(kind, v) {
        const held = v.newChat ? null : heldElsewhere();
        return {
            tool: 'batch', command: kind, options: { size: v.size, 'new-chat': v.newChat || !!held, 'same-chat': v.sameChat && !held },
            confirm: held ? t('chat.confirmNoConsole', { n: held.epoch, via: t('chat.held.' + held.chat.via) }) : null,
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
            // agy continues only conversations it holds, and an API takes only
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
                    confirm: t(stuck, { n: b.epoch, k: fmtNum(b.chat.api.estimate || 0), limit: fmtNum(delivery.limit()) }),
                    cancelToManual: b.chat.via === 'manual',
                };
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

    async function init() {
        const body = { tokens: values().tokens };
        if (ctx.langInput.value.trim()) body.lang = ctx.langInput.value.trim();
        if (ctx.suffixInput.value.trim()) body.suffix = ctx.suffixInput.value.trim();
        try {
            await api(`/api/projects/${P}/chat/init`, { method: 'POST', body });
            ctx.appendSeparator(t('mon.logRunSeparator', { stage: t('chat.cmd.prep.init') }));
            ctx.onJobStarted?.();
        } catch (e) {
            toast(e.message, 'error');
        }
    }

    async function start(stage) {
        if (stage === 'c.project') return init();
        const cmd = nextCommand(stage);
        if (!cmd) return;
        if (cmd.error) { toast(cmd.error, 'error'); return; }
        if (cmd.manual) { openManual(); toast(t(cmd.waiting ? 'chat.waitingAnswer' : 'chat.builtManual'), 'ok'); return; }
        if (cmd.confirm && !confirm(cmd.confirm)) { if (cmd.cancelToManual) openManual(); return; }
        chain = { stage, last: cmd.command };
        await runCommand(cmd);
    }

    /** A job has ended: take in what it wrote, and carry Start on if it was Start's. */
    async function onJobEnd(code) {
        const was = chain;
        chain = null;
        await load();
        // The quota is asked anew only when agy spent some: every asking starts
        // agy. Not again when a turn of this job has just had it asked.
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

    function projectHtml() {
        const s = ctx.summary();
        if (s?.total) {
            const size = chat.chunkSize ? `${chat.chunkSize.base}+${chat.chunkSize.overflow}` : t('chat.sizeUnknown');
            return `<div class="cfg-hint">${esc(t('chat.projectMade', { n: s.total, size }))}</div>`;
        }
        return `<div class="cfg-hint">${esc(t('chat.purpose.project'))}</div>
            <div class="chat-row">
                <label>${esc(t('chat.chunkTokens'))}
                    <input id="ch-tokens" data-keep type="number" min="200" step="500" value="${chat.defaults.chunkTokens}" style="width:90px"></label>
                <span class="cfg-hint">${esc(t('chat.chunkTokensHint'))}</span>
            </div>`;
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

    /** One request: copy it, download it, and — the first one still unanswered — paste its answer. */
    function promptRow(dir, p, k, total, open, label) {
        const state = p.answered ? `<span class="badge b-success">${esc(t('chat.answered'))}</span>`
            : p.stale ? `<span class="badge b-blocked" title="${esc(t('chat.staleTitle'))}">${esc(t('chat.stale'))}</span>` : '';
        return `<div class="chat-prompt" data-dir="${dir}" data-name="${esc(p.name)}" data-answer="${esc(p.answer)}">
            <div class="rev-head">
                <strong>${esc(label || t('chat.promptN', { n: k + 1, total }))}</strong>
                <span class="cfg-hint">${esc(mb(p.chars))}</span> ${state}
                <span class="spacer"></span>
                <button data-ch="copy">${esc(t('rev.copy'))}</button>
                <a class="btn" href="/api/projects/${P}/chat/file?dir=${dir}&name=${encodeURIComponent(p.name)}&download=1">${esc(t('rev.download'))}</a>
            </div>
            ${open ? `<textarea id="ch-answer-${dir}-${k}" data-keep rows="5" placeholder="${esc(t('chat.pasteAnswer'))}"></textarea>
                <div class="chat-row"><span class="spacer"></span><button data-ch="save" class="primary">${esc(t('chat.saveAnswer'))}</button></div>` : ''}
        </div>`;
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
                <label><input id="ch-replace" data-keep type="checkbox"> ${esc(t('chat.replaceFindings'))}</label>`,
        }[stage];
        const built = x?.build
            ? t('chat.builtAt', { at: fmtDate(x.build.createdAt), n: x.prompts.length }) + (x.build.reference ? ` · ${x.build.reference}` : '')
            : t('chat.notBuilt');
        const firstOpen = (x?.prompts || []).findIndex(p => !p.answered);
        const rows = (x?.prompts || []).map((p, k) => promptRow(tool, p, k, x.prompts.length, k === firstOpen)).join('');
        const hint = tool === 'reference' && x?.build?.separate ? t('chat.manualHint.separate') : t('chat.manualHint.' + tool);
        return `<div class="cfg-hint">${esc(t('chat.purpose.' + tool))}</div>
            <div class="chat-row">${opts}</div>
            <div class="chat-row">
                <span class="cfg-hint">${esc(built)}</span>
                ${x?.prompts?.length ? `<span class="cfg-hint">· ${esc(t('chat.answers', { n: answered(x), total: x.prompts.length }))}</span>` : ''}
                ${x?.sent ? `<span class="cfg-hint">· ${esc(t('chat.sentUsed', { via: t('chat.held.' + x.sent.via), model: x.sent.model || '?', turns: x.sent.turns, context: fmtNum(x.sent.context || 0) }))}</span>` : ''}
                <span class="spacer"></span>
                <button data-ch="build">${esc(t(x?.build ? 'chat.rebuild' : 'chat.build'))}</button>
                ${!delivery.manual() && x?.prompts?.length && !allAnswered(x) ? `<button data-ch="run" ${delivery.problem() ? 'disabled' : ''}>${esc(t('chat.send.' + delivery.via()))}</button>` : ''}
                ${allAnswered(x) ? `<button data-ch="apply" class="primary">${esc(t('chat.apply'))}</button>` : ''}
            </div>
            ${stage === 'c.prep' && x?.report ? reportHtml(x.report) : ''}
            ${rows && delivery.manual() ? `<div id="ch-manual"><div class="cfg-hint">${esc(hint)}</div>${rows}</div>` : ''}`;
    }

    function batchHtml(kind) {
        const b = chat.batch;
        const s = ctx.summary();
        const turns = b?.turns || [];
        const last = turns.at(-1);
        const pending = last && !last.importedAt ? last : null;
        // The last one of this step's own: a translation turn says nothing about the fixes.
        const lastDone = turns.findLast(tr => tr.importedAt && (tr.kind === 'fix') === (kind === 'fix'));
        // A turn for a chat an API or agy held has no console to be pasted into.
        const noConsole = pending && !pending.newChat && !pending.answers.length ? heldElsewhere() : null;
        const byHand = delivery.manual();
        // By API the chat has another size and another limit.
        const size = delivery.via() === 'api' ? { estimate: b?.chat.api.estimate, limit: delivery.limit() } : b?.chat;
        const chatLine = b?.epoch
            ? t('chat.chatLine', { n: b.epoch, k: fmtNum(size.estimate || 0), limit: fmtNum(size.limit),
                how: t(b.chat.measured && delivery.via() !== 'api' ? 'chat.measured' : 'chat.assumed') })
                + ' · ' + t('chat.held.' + b.chat.via)
                + (b.summaries.length ? ' · ' + t('chat.summaries', { list: b.summaries.join(', ') }) : '')
                + (b.chat.closed ? ' · ' + t('chat.closed') : '')
            : t('chat.noChatYet');
        const full = b?.epoch && !b.chat.closed && (size.estimate || 0) >= size.limit * 0.9;
        const queued = queuedCount(s);
        // Only a chat this way of sending can go on with: by hand one a console
        // has, through agy one agy holds; by API any.
        const canGoOn = b?.epoch && !b.chat.closed
            && (byHand ? !heldElsewhere() : delivery.via() !== 'cli' || b.chat.via === 'cli');

        // The book remembers the size last sent, one for translation, one for fixes.
        const opts = `<label>${esc(t('chat.size'))} <input id="ch-size" data-keep type="number" min="1" value="${b?.sizes?.[kind] || chat.defaults.size}" style="width:56px"></label>
            ${kind === 'next' && !byHand ? `<label title="${esc(t('chat.turnsTitle'))}">${esc(t('chat.turns'))} <input id="ch-turns" data-keep type="number" min="1" placeholder="${esc(t('chat.turnsAll'))}" style="width:110px"></label>` : ''}
            <label title="${esc(t('chat.newChatTitle'))}"><input id="ch-newchat" data-keep type="checkbox"> ${esc(t('chat.newChat'))}</label>
            ${canGoOn ? `<label title="${esc(t('chat.sameChatTitle'))}"><input id="ch-samechat" data-keep type="checkbox"> ${esc(t('chat.sameChat'))}</label>` : ''}
            ${byHand ? '' : `<label title="${esc(t('chat.noSummaryTitle'))}"><input id="ch-nosummary" data-keep type="checkbox"> ${esc(t('chat.noSummary'))}</label>`}`;

        const refused = lastDone?.refused?.length ? ': ' + lastDone.refused.map(r => `${r.id} (${r.code})`).join(', ') : '';
        const lastHtml = lastDone ? `<div class="cfg-hint">${esc(t(kind === 'fix' ? 'chat.lastFixTurn' : 'chat.lastTurn', {
            n: lastDone.n, chunks: lastDone.chunks, accepted: lastDone.accepted ?? '—', refused: lastDone.refused.length,
        }) + refused)}</div>` : '';

        let manual;
        if (noConsole) {
            manual = `<div class="chat-prompt" data-kind="${pending.kind}">
                <div>${esc(t(pending.kind === 'fix' ? 'chat.noConsoleFix' : 'chat.noConsoleTurn',
                    { turn: pending.n, chunks: pending.chunks, n: noConsole.epoch, via: t('chat.held.' + noConsole.chat.via) }))}</div>
                <div class="chat-row"><button data-ch="drop-turn" title="${esc(t('chat.dropTurnTitle'))}">${esc(t('chat.dropTurn'))}</button><button data-ch="rebuild-turn">${esc(t('chat.rebuildNewChat'))}</button></div>
            </div>`;
        } else if (pending) {
            const turnLabel = t(pending.kind === 'fix' ? 'chat.fixTurnN' : 'chat.turnN', { n: pending.n, chunks: pending.chunks });
            manual = `<div class="chat-prompt" data-dir="batch" data-name="${esc(pending.file || '')}" data-answer="answer_${pad(pending.n)}.txt" data-kind="${pending.kind}">
                <div class="rev-head">
                    <strong>${esc(turnLabel)}</strong>
                    ${pending.tokens ? `<span class="cfg-hint">~${esc(fmtNum(pending.tokens))}</span>` : ''}
                    <span class="badge ${pending.newChat ? 'b-blocked' : 'b-success'}">${esc(t(pending.newChat ? 'chat.pasteNew' : 'chat.pasteSame', { n: pending.epoch }))}</span>
                    <span class="spacer"></span>
                    ${pending.file ? `<button data-ch="copy">${esc(t('rev.copy'))}</button>
                    <a class="btn" href="/api/projects/${P}/chat/file?dir=batch&name=${pending.file}&download=1">${esc(t('rev.download'))}</a>` : ''}
                </div>
                ${pending.answers.length
                    ? `<div class="chat-row"><span class="cfg-hint">${esc(t('chat.answerSaved', { files: pending.answers.join(', ') }))}</span>
                        <span class="spacer"></span><button data-ch="drop-turn" title="${esc(t('chat.dropTurnTitle'))}">${esc(t('chat.dropTurn'))}</button><button data-ch="import" class="primary">${esc(t('chat.import'))}</button></div>`
                    : `<textarea id="ch-answer-batch-${pending.n}" data-keep rows="5" placeholder="${esc(t('chat.pasteAnswer'))}"></textarea>
                        <div class="chat-row">
                            <label title="${esc(t('chat.chatTokensTitle'))}">${esc(t('chat.chatTokens'))}
                                <input id="ch-chattokens" data-keep type="number" min="1" style="width:110px"></label>
                            <span class="spacer"></span>
                            <button data-ch="drop-turn" title="${esc(t('chat.dropTurnTitle'))}">${esc(t('chat.dropTurn'))}</button>
                            <button data-ch="rebuild-turn">${esc(t('chat.rebuildTurn'))}</button>
                            <button data-ch="save-import" class="primary">${esc(t('chat.saveImport'))}</button>
                        </div>`}
            </div>`;
        } else {
            const summaryWaiting = b?.summaryPrompt && !b.chat.closed;
            manual = `<div class="chat-row">
                    <button data-ch="next" data-kind="${kind}" ${kind === 'fix' && !queued ? 'disabled' : ''}>${esc(t(kind === 'fix' ? 'chat.buildFixTurn' : 'chat.buildTurn'))}</button>
                    ${b?.epoch && !b.chat.closed && !heldElsewhere() ? `<button data-ch="summary" title="${esc(t('chat.askSummaryTitle'))}">${esc(t('chat.askSummary'))}</button>` : ''}
                </div>
                ${summaryWaiting ? promptRow('batch', { name: b.summaryPrompt, answer: `summary_${b.epoch}.txt`, chars: 0 }, 0, 1, true, t('chat.summaryPrompt', { n: b.epoch })).replace('data-ch="save"', 'data-ch="save-summary"') : ''}`;
        }

        return `<div class="cfg-hint">${esc(t(kind === 'fix' ? 'chat.purpose.fix' : 'chat.purpose.batch'))}</div>
            <div class="chat-line ${full ? 'chat-low' : ''}">${esc(chatLine)}${full ? ' — ' + esc(t(byHand ? 'chat.nearlyFull' : 'chat.nearlyFullAuto')) : ''}</div>
            ${kind === 'fix' ? `<div class="cfg-hint">${esc(queued ? t('chat.fixQueued', { n: queuedChunks(s), advice: queued }) : t('chat.fixNothing'))}</div>` : ''}
            ${lastHtml}
            ${b?.redo && kind === 'next' ? `<div class="cfg-hint">${esc(t('chat.redo', { list: b.redo }))}</div>` : ''}
            <div class="chat-row">${opts}
                <span class="spacer"></span>
                ${byHand ? '' : `<button data-ch="run" class="primary" ${delivery.problem() || (kind === 'fix' && !queued) ? 'disabled' : ''}>${esc(t(kind === 'fix' ? 'chat.sendFix' : 'chat.send.' + delivery.via()))}</button>`}
            </div>
            ${delivery.via() === 'api' ? '<div class="cfg-hint" data-dv="cost" aria-live="polite"></div>' : ''}
            ${byHand || pending?.answers.length
                ? `<div id="ch-manual">${byHand && !noConsole ? `<div class="cfg-hint">${esc(t('chat.manualHint.batch'))}</div>` : ''}${manual}</div>`
                : pending ? `<div class="chat-row"><span class="cfg-hint">${esc(t(pending.kind === 'fix' ? 'chat.pendingFixTurn' : 'chat.pendingTurn', { n: pending.n, chunks: pending.chunks })
                    + (noConsole ? '' : ' ' + t('chat.pendingByHand')))}</span><span class="spacer"></span><button data-ch="drop-turn" title="${esc(t('chat.dropTurnTitle'))}">${esc(t('chat.dropTurn'))}</button></div>` : ''}`;
    }

    let drawnStage = null;     // the step whose card was drawn last
    function draw() {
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
        const body = {
            'c.project': projectHtml,
            'c.prep': () => exchangeHtml('c.prep'),
            'c.reference': () => exchangeHtml('c.reference'),
            'c.prune': () => exchangeHtml('c.prune'),
            'c.batch': () => batchHtml('next'),
            'c.fix': () => batchHtml('fix'),
        }[stage];
        el.innerHTML = `<div class="card chat-card">
            ${CHAT_TOOL[stage] ? delivery.html() : ''}
            ${body ? body() : `<div class="cfg-hint">${esc(t('chat.pipelineStep'))}</div>`}
        </div>`;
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
        if (!['ch-size', 'ch-newchat', 'ch-samechat', 'ch-nosummary'].includes(e.target.id)) return;
        // A new chat and the same one: ticking one unticks the other.
        const other = { 'ch-newchat': '#ch-samechat', 'ch-samechat': '#ch-newchat' }[e.target.id];
        if (other && e.target.checked && el.querySelector(other)) el.querySelector(other).checked = false;
        // A fix carries its text, translation and advice with it, and by API a
        // summary costs the whole old chat once more: off unless asked for.
        if (e.target.id === 'ch-newchat' && ctx.selected() === 'c.fix' && delivery.via() === 'api') {
            el.querySelector('#ch-nosummary').checked = e.target.checked;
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
        const stage = ctx.selected();
        const v = values();
        const row = btn.closest('.chat-prompt');
        const action = btn.dataset.ch;

        if (action === 'upload') {
            uploadFor = btn.dataset.for;
            uploadInput.click();
            return;
        }

        if (action === 'copy') {
            try {
                const res = await api(`/api/projects/${P}/chat/file?dir=${row.dataset.dir}&name=${encodeURIComponent(row.dataset.name)}`);
                await navigator.clipboard.writeText(res.text);
                btn.textContent = t('rev.copied');
            } catch (err) { toast(t('rev.copyFailed') + ' ' + err.message, 'error'); }
            return;
        }

        if (action === 'save' || action === 'save-import' || action === 'save-summary') {
            const area = row.querySelector('textarea');
            if (!area?.value.trim()) return;
            btn.disabled = true;
            try {
                const saved = await api(`/api/projects/${P}/chat/answer`, {
                    method: 'POST', body: { dir: row.dataset.dir, name: row.dataset.answer, text: area.value },
                });
                area.value = '';
                if (action === 'save-import') {
                    await runCommand({ tool: 'batch', command: 'import', options: { 'chat-tokens': v.chatTokens } });
                } else {
                    toast(t(saved.added ? 'chat.povAdded' : action === 'save-summary' ? 'chat.summarySaved' : 'chat.answerTaken'), 'ok');
                }
                await load();
                draw();
                ctx.onChange();
                const x = chat?.[CHAT_TOOL[stage]];
                if (action === 'save' && allAnswered(x)) toast(t('chat.allAnswered'), 'ok');
            } catch (err) {
                toast(err.message, 'error');
            }
            btn.disabled = false;
            return;
        }

        let cmd = null;
        if (action === 'build') {
            const x = chat?.[CHAT_TOOL[stage]];
            if (x?.prompts?.some(p => p.answered) && !confirm(t('chat.rebuildConfirm'))) return;
            cmd = buildCommand(stage, v);
        }
        if (action === 'run') cmd = (stage === 'c.batch' || stage === 'c.fix') ? nextCommand(stage) : sendCommand(stage);
        if (action === 'apply') cmd = applyCommand(stage, v);
        if (action === 'import') cmd = { tool: 'batch', command: 'import', options: { 'chat-tokens': v.chatTokens } };
        if (action === 'next') cmd = handTurn(btn.dataset.kind === 'fix' ? 'fix' : 'next', v);
        if (action === 'rebuild-turn') {
            cmd = handTurn(row.dataset.kind === 'fix' ? 'fix' : 'next', v);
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
        if (cmd.confirm && !confirm(cmd.confirm)) { if (cmd.cancelToManual) openManual(); return; }
        // Sending carries on into the import and the next turns by
        // itself; the other buttons do the one thing they say.
        chain = action === 'run' ? { stage, last: cmd.command } : null;
        await runCommand(cmd);
    });

    /**
     * The book's state was written while a job runs. In a run agy carries that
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
     * from another tab: whether agy carries it is read off its arguments, so
     * its quota is asked after its turns and its end as if started here.
     */
    function adoptJob(job) {
        if (!job?.running) return;
        const args = job.args || [];
        agentRan = args.some((a, i) => a === '--via' && args[i + 1] === 'cli');
    }

    return {
        load, draw, steps, recommend, start, onJobEnd, onStateChange, adoptJob,
        loadDelivery: () => delivery.load(),
        mode,
        setMode(m) { if (chat) chat.mode = m; },
    };
}

// ============================================================
// Monitor
// ============================================================

async function renderMonitor(prefix) {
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
                        <span><span class="dot" style="background:#1e5e41"></span>${esc(t('status.success'))}</span>
                        <span><span class="dot" style="background:#6b5320"></span>${esc(t('status.best_effort'))}</span>
                        <span><span class="dot" style="background:#29456e"></span>${esc(t('status.in_progress'))}</span>
                        <span><span class="dot" style="background:#5e2020"></span>${esc(t('status.blocked'))}</span>
                        <span><span class="dot" style="background:#1f242e"></span>${esc(t('status.pending'))}</span>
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

    cleanup = () => {
        es.close();
        clearInterval(jobPoll);
        window.removeEventListener('resize', fitLog);
        document.removeEventListener('visibilitychange', onVisible);
    };
}

// ============================================================
// Book (export metadata + FB2 download)
// ============================================================

async function renderBook(prefix) {
    setCrumbs(`${crumbHome()} / ${crumbBook(prefix)} / ${esc(t('book.crumb'))}`);
    app.innerHTML = `<div class="loading">${esc(t('common.loading'))}</div>`;

    let meta, summary = null;
    try { meta = await api(`/api/projects/${encodeURIComponent(prefix)}/book-meta`); }
    catch (e) { app.innerHTML = `<div class="loading">${esc(t('common.error', { msg: e.message }))}</div>`; return; }
    try { summary = await api(`/api/projects/${encodeURIComponent(prefix)}/summary`); } catch { /* optional */ }

    const done = summary ? summary.statuses.success + summary.statuses.best_effort : 0;
    const coverUrl = () => `/api/projects/${encodeURIComponent(prefix)}/cover?ts=${Date.now()}`;

    app.innerHTML = `
        <div class="toolbar"><h2 style="margin:0">📖 ${esc(t('book.heading'))}: ${esc(prefix)}</h2>
            <span class="spacer"></span>${helpLink('book')}</div>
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
            ${manualCallBox('structure')}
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
    cleanup = stopStructureTimers;
    const clock = ms => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
    const runningLine = (run) => {
        const viaKey = { agy: 'cfg.provider.agy', google: 'cfg.group.google_model', local: 'cfg.group.logic_model',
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
                <button id="b-structure-run" class="primary" ${rep.running ? 'disabled' : ''}>${esc(t(rep.running ? 'book.structureRunning' : rep.marked ? 'book.structureRerun' : 'book.structureRun'))}</button>
                <button id="b-structure-edit" ${rep.running ? 'disabled' : ''}>${esc(t('book.structureEdit'))}</button>
                <span class="cfg-hint">${esc(t('book.structureCost', { n: rep.candidates, tokens: fmtNum(rep.tokens) }))}</span>
            </div>` : ''}
            ${rep.hand && rep.marked ? `<div class="cfg-hint">${esc(t('book.structureRerunKeeps'))}</div>` : ''}
            ${rows ? `<div class="outline" style="max-height:360px;overflow:auto">${rows}</div>` : ''}`;
        document.getElementById('b-structure-edit')?.addEventListener('click', () => editStructure(rep));
        document.getElementById('b-structure-run')?.addEventListener('click', async (e) => {
            const btn = e.currentTarget;
            btn.disabled = true;
            btn.textContent = t('book.structureRunning');
            posting = true;
            const call = api(`/api/projects/${encodeURIComponent(prefix)}/structure`, { method: 'POST' });
            // The call answers only when it is over; what it is doing meanwhile
            // is asked separately, a moment after it has been registered.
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
                toast(err.message, 'error');
                // The card keeps the failure; redraw from the server's record.
                try { drawStructure(await api(`/api/projects/${encodeURIComponent(prefix)}/structure`)); }
                catch { btn.disabled = false; btn.textContent = t(rep.marked ? 'book.structureRerun' : 'book.structureRun'); }
            }
        });
        watchStructure(rep);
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
            document.getElementById('st-cancel').addEventListener('click', () => {
                if (editing.dirty && !confirm(t('book.structureLeave'))) return;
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
    // By hand, for when the model is busy or the API is out of reach: the same
    // prompt to a web console, the answer back through the same checks.
    wireBookCalls(prefix, loadStructure);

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

// ============================================================
// Passport view
// ============================================================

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

async function renderPassport(prefix) {
    setCrumbs(`${crumbHome()} / ${crumbBook(prefix)} / ${esc(t('pass.heading'))}`);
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
            ${bookCallCard('passport')}`;
        wireBookCalls(prefix, () => renderPassport(prefix));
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
            ${helpLink('passport')}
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
            <span class="cfg-hint" id="p-notes-cost"></span>
        </div>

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
            ${bookCallCard('povmap')}` : ''}
        ${p.source?.model ? `<div class="cfg-hint" style="margin-top:12px">${esc(t('pass.source', { model: p.source.model, date: fmtDate(p.source.generatedAt) }))}${p.source.povMapFrom ? ` · ${esc(t('pass.mapFrom.' + p.source.povMapFrom))}` : ''}</div>` : ''}
        ${bookCallCard('passport')}
    `;

    wireBookCalls(prefix, () => renderPassport(prefix));

    const dirtyEl = document.getElementById('p-dirty');
    const markDirty = () => { dirty = true; dirtyEl.hidden = false; };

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
    const renderNotes = () => {
        notesBody.innerHTML = p.notes.length ? p.notes.map((n, i) => {
            const status = n.status || 'proposed';
            const actions = [
                status !== 'accepted' ? `<button class="primary" data-note="accepted" data-ni="${i}">${esc(t('pass.noteAccept'))}</button>` : '',
                status !== 'rejected' ? `<button class="btn" data-note="rejected" data-ni="${i}">${esc(t('pass.noteReject'))}</button>` : '',
                n.source !== 'model' ? `<button class="danger" data-note="delete" data-ni="${i}" title="${esc(t('pass.noteDelete'))}">✕</button>` : '',
            ].join(' ');
            return `<tr data-ni="${i}" class="note-${status}"${status === 'rejected' ? ' style="opacity:.5"' : ''}>
                <td><input data-nf="topic" value="${esc(n.topic || '')}"></td>
                <td><div class="grow" data-val="${esc(n.advice || '')}"><textarea data-nf="advice" rows="1">${esc(n.advice || '')}</textarea></div>${boundsRow(n, i)}</td>
                <td><div class="cfg-hint">${esc(t('pass.noteStatus.' + status))}${n.source === 'hand' ? ' · ' + esc(t('pass.noteHand')) : n.source === 'review' ? ' · ' + esc(t('pass.noteReview')) : ''}</div>${actions}</td>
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
    };
    renderNotes();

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
        const btn = e.target.closest('button[data-note]');
        if (!btn) return;
        const i = +btn.dataset.ni;
        if (btn.dataset.note === 'delete') p.notes.splice(i, 1);
        else p.notes[i].status = btn.dataset.note;
        // Rows below a deleted one move up; a search left open would follow
        // the wrong note.
        picking = null;
        notesChanged = true;
        renderNotes();
        markDirty();
    });
    document.getElementById('p-note-add').addEventListener('click', () => {
        // Written by the person, so accepted from the start.
        p.notes.push({ topic: '', advice: '', status: 'accepted', source: 'hand' });
        notesChanged = true;
        renderNotes();
        notesBody.querySelector(`tr[data-ni="${p.notes.length - 1}"] input`)?.focus();
        markDirty();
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
            if (notesChanged) {
                try { data.notesTokens = (await api(`/api/projects/${encodeURIComponent(prefix)}/passport`)).notesTokens; } catch { /* the count only */ }
                notesChanged = false;
                renderNotes();
            }
        } catch (e) {
            toast(t('gloss.saveError', { msg: e.message }), 'error');
        }
    });

    cleanup = () => { app.removeEventListener('input', onPassportInput); };
    guardLeaving(() => dirty, t('pass.leaveConfirm'));
}

// ============================================================
// Chunk view
// ============================================================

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
async function renderHistory(prefix, params = new URLSearchParams()) {
    setCrumbs(`${crumbHome()} / ${crumbBook(prefix)} / ${esc(t('hist.heading'))}`);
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
                <span class="spacer"></span>
                ${helpLink('history')}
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
        if (!confirm(t('hist.revertConfirm', { what: many }))) return;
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

async function renderChunk(prefix, i, params = new URLSearchParams()) {
    const focusKey = params.get('finding') || '';
    setCrumbs(`${crumbHome()} / ${crumbBook(prefix)} / ${esc(t('chunk.crumb', { n: i + 1 }))}`);
    app.innerHTML = `<div class="loading">${esc(t('common.loading'))}</div>`;

    let data;
    try { data = await api(`/api/projects/${encodeURIComponent(prefix)}/chunks/${i}`); }
    catch (e) { app.innerHTML = `<div class="loading">${esc(t('common.error', { msg: e.message }))}</div>`; return; }

    const { chunk, total } = data;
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
            <span class="badge" title="${esc(t('chunk.termsTitle'))}">${extracted ? esc(t('chunk.termsExtracted', { n: nTerms ?? '✓' })) : esc(t('chunk.termsNot'))}</span>
            ${helpLink('chunk')}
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
        if (ta.value !== (chunk.translation || '') && !confirm(t('chunk.replaceUnsaved'))) return;
        if (confirmText && !confirm(confirmText)) return;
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
    cleanup = () => document.removeEventListener('keydown', onKey);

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
        if (!confirm(question)) return;
        try {
            await api(`/api/projects/${encodeURIComponent(prefix)}/chunks/${i}`, { method: 'PUT', body: { reset: true } });
            toast(t('chunk.resetDone'), 'ok');
            renderChunk(prefix, i);
        } catch (e) {
            toast(e.message, 'error');
        }
    });
}

// ============================================================
// Settings (config.js via config.overrides.json)
// ============================================================

async function renderSettings() {
    setCrumbs(`${crumbHome()} / ${esc(t('settings.title'))}`);
    app.innerHTML = `<div class="loading">${esc(t('common.loading'))}</div>`;

    let data;
    try { data = await api('/api/config'); }
    catch (e) { app.innerHTML = `<div class="loading">${esc(t('common.error', { msg: e.message }))}</div>`; return; }

    const groups = data.groups;
    const fieldId = (g, k) => `cfg__${g}__${k}`;
    // Remembered, because which of the two a person needs is a property of the
    // person, not of the visit.
    const simple = (localStorage.getItem('prozetta.settings.mode') || 'simple') !== 'advanced';

    // When a change starts to matter. 'newBooks' cannot touch anything already
    // produced; 'nextRun' applies to the very next stage, including one that
    // continues a half-translated book.
    const EFFECT = {
        chunkBaseTokens: 'newBooks', chunkOverflowTokens: 'newBooks',
        targetLanguage: 'newBooks', langSuffix: 'newBooks',
        approvalScoreThreshold: 'nextRun', redraftScoreThreshold: 'nextRun',
        translationMaxRedrafts: 'nextRun', translationMaxRetries: 'nextRun',
        temperature: 'nextRun', promptLang: 'nextRun',
        consolidationBatchSize: 'nextRun', dossierMaxTokens: 'nextRun',
    };

    // Wording for a field, most specific first: a group may override the shared
    // text where the same key means something different in its context.
    // Returns '' when nothing is written, so callers can leave the row bare
    // rather than print a raw key at the reader.
    const tr = (prefix, groupId, key) => {
        for (const candidate of [`${prefix}${groupId}.${key}`, `${prefix}${key}`]) {
            const value = t(candidate);
            if (value !== candidate) return value;
        }
        return '';
    };

    function fieldHtml(groupId, f) {
        const id = fieldId(groupId, f.key);
        const hintKey = 'cfg.hint.' + f.key;
        const hintRaw = t(hintKey);
        const hint = hintRaw !== hintKey ? `<span class="cfg-hint">${esc(hintRaw)}</span>` : '';
        const ovr = f.overridden ? `<span class="badge cfg-ovr">${esc(t('settings.overridden'))}</span>` : '';

        let input;
        if (f.type === 'secret') {
            const status = f.set ? t('settings.apiKeySet') : t('settings.apiKeyUnset');
            input = `<input type="password" id="${id}" data-type="secret" autocomplete="off"
                        placeholder="${esc(t('settings.apiKeyPlaceholder'))}">
                     <span class="cfg-hint">${esc(status)}</span>`;
        } else if (f.type === 'bool') {
            input = `<input type="checkbox" id="${id}" data-type="bool" data-orig="${f.value ? '1' : ''}" ${f.value ? 'checked' : ''}>`;
        } else if (groupId === 'book_model' && f.key === 'provider') {
            // A free-text provider name is a typo waiting to happen, and the
            // failure it produces ("Invalid provider in book_model: gugle")
            // arrives only when a book pass is run, long after the mistake.
            const opts = BOOK_PROVIDERS.map(v =>
                `<option value="${esc(v)}" ${f.value === v ? 'selected' : ''}>${esc(providerName(v))}</option>`).join('');
            input = `<select id="${id}" data-type="string" data-orig="${esc(f.value)}">${opts}</select>${hint}`;
        } else if (groupId === 'book_model' && f.key === 'thinkingLevel') {
            const opts = ['', 'low', 'medium', 'high'].map(v =>
                `<option value="${v}" ${(f.value || '') === v ? 'selected' : ''}>${esc(t('cfg.thinking.' + (v || 'default')))}</option>`).join('');
            input = `<select id="${id}" data-type="string" data-orig="${esc(f.value || '')}">${opts}</select>${hint}`;
        } else if (f.key === 'promptLang') {
            const opts = ['ru', 'en'].map(v =>
                `<option value="${v}" ${f.value === v ? 'selected' : ''}>${esc(t('cfg.promptLang.' + v))}</option>`).join('');
            input = `<select id="${id}" data-type="string" data-orig="${esc(f.value)}">${opts}</select>${hint}`;
        } else if (f.type === 'int' || f.type === 'float') {
            const step = f.type === 'int' ? '1' : '0.1';
            input = `<input type="number" step="${step}" id="${id}" data-type="${f.type}" data-orig="${esc(f.value)}" value="${esc(f.value)}">${hint}`;
        } else {
            input = `<input type="text" id="${id}" data-type="string" data-orig="${esc(f.value)}" value="${esc(f.value)}">${hint}`;
        }
        // A field is named in the reader's language and explained in a sentence.
        // The config key stays visible, small: it is what support requests are
        // written in ("set consolidationBatchSize to 20"), and it is the only
        // name the file on disk knows.
        const name = tr('cfg.label.', groupId, f.key) || f.key;
        const desc = tr('cfg.desc.', groupId, f.key);
        // Half of these settings do nothing to work already done, and the other
        // half change a book mid-way. Which is which is not guessable from the
        // name, and getting it wrong means either a needless re-run or a book
        // whose halves were made under different rules.
        const when = EFFECT[f.key] ? t('cfg.effect.' + EFFECT[f.key]) : '';
        return `<div class="cfg-field">
            <label for="${id}">
                <span class="cfg-name">${esc(name)}</span>
                <span class="cfg-key">${esc(f.key)}</span>${ovr}
            </label>
            <div class="cfg-input">${input}</div>
            ${desc ? `<div class="cfg-desc">${esc(desc)}</div>` : ''}
            ${when ? `<div class="cfg-effect cfg-effect-${esc(EFFECT[f.key])}">${esc(when)}</div>` : ''}
        </div>`;
    }

    const groupProvider = { logic_model: 'local', google_model: 'google', groq_model: 'groq' };
    // The card that is not one service but whichever one you point it at.
    const PRESET_GROUP = 'groq_model';
    // 'openai' exists only here: the large model's own OpenAI-compatible
    // endpoint, with no card of its own to inherit an address from.
    // 'agy' too: the agy CLI on its subscription, with no address or key.
    const BOOK_PROVIDERS = ['google', 'local', 'groq', 'openai', 'agy'];
    const providerName = (p) => {
        const gid = Object.keys(groupProvider).find(k => groupProvider[k] === p);
        return gid ? t('cfg.group.' + gid) : t('cfg.provider.' + p);
    };

    // Google-only: a "load available models" picker that fills the modelName
    // field from the live ListModels API. Token limits come live from the API;
    // Free-tier RPM/TPM/RPD are overlaid from the server's curated table (the API
    // has no rate limits). The dashboard link covers authoritative rate/usage.
    //
    // The large model's card has one too, shown while its provider is Google:
    // the models are Google's, the key is the Google card's.
    function modelsPickerHtml(g) {
        if (g.id !== 'google_model' && g.id !== 'book_model') return '';
        return `<div class="cfg-models" data-group="${esc(g.id)}">
            <div class="cfg-models-bar">
                <button class="btn cfg-load-models" type="button">${esc(t('settings.loadModels'))}</button>
                <a class="cfg-hint cfg-dash-link" href="https://aistudio.google.com/rate-limit" target="_blank" rel="noopener">${esc(t('settings.rateDashboard'))}</a>
                <label class="cfg-freeonly cfg-hint" hidden><input type="checkbox" class="cfg-models-freeonly"> ${esc(t('settings.freeOnly'))}</label>
                <span class="cfg-models-status cfg-hint"></span>
            </div>
            <select class="cfg-models-select" hidden></select>
            <span class="cfg-models-info cfg-hint"></span>
        </div>`;
    }

    // Presets, on the one card that needs them. A free tier runs out and the
    // answer is another service: another address, another key, another model
    // name — four fields the person who asked for this was keeping in a text
    // file beside the program. The other cards are one service each, where a
    // preset would be a name for the thing already on screen.
    function presetsHtml(g) {
        if (g.id !== PRESET_GROUP) return '';
        return `<div class="cfg-presets">
            <span class="cfg-hint">${esc(t('settings.presets'))}</span>
            <select data-preset="pick"><option value="">${esc(t('settings.presetPick'))}</option></select>
            <button data-preset="save" type="button">${esc(t('settings.presetSave'))}</button>
            <button data-preset="del" type="button" class="danger" disabled>${esc(t('settings.presetDelete'))}</button>
        </div>`;
    }

    function groupHtml(g) {
        const provider = groupProvider[g.id];
        const isBook = g.id === 'book_model';
        // The large model is tested as it will actually run — its own block over
        // whichever provider it names — so the server is asked by group, not by
        // provider. Testing the provider card alone would prove nothing: the
        // book profile can override the model and the address.
        const testArea = (provider || isBook) ? `
            <span class="cfg-test-area">
                <button class="btn cfg-test" data-testid="${esc(g.id)}" data-group="${esc(g.id)}" ${provider ? `data-provider="${esc(provider)}"` : ''}>${esc(t('settings.test'))}</button>
                <span class="cfg-test-result" data-for="${esc(g.id)}"></span>
            </span>` : '';
        // Both badges live in every provider card; CSS shows each only on the
        // matching class, so changing a select just moves the classes around.
        const badges = provider
            ? `<span class="badge cfg-active-badge">${esc(t('settings.activeBadge'))}</span>` +
              `<span class="badge cfg-book-badge">${esc(t('settings.bookBadge'))}</span>`
            : '';
        const classes = ['card', 'cfg-group'];
        if (provider && provider === activeProvider) classes.push('cfg-active');
        if (provider && provider === bookProvider) classes.push('cfg-uses-book');
        const groupDesc = t('cfg.groupdesc.' + g.id);
        // The card carries its name and nothing else. It used to show the store's
        // own id beside it — `groq_model` next to "Another service", which is a
        // card that has not been about Groq for a long time. Field keys stay:
        // those are what the guide and a support answer name ("Settings → the
        // Google group → maxRPM"), and the label above them is a Russian
        // sentence. A group id is named by nobody.
        const title = `<span class="cfg-title-name">${esc(t('cfg.group.' + g.id))}</span>` + badges + testArea;
        return `<div class="${classes.join(' ')}" ${provider ? `data-provider="${esc(provider)}"` : ''} data-group="${esc(g.id)}">
            <div class="title">${title}</div>
            ${groupDesc.startsWith('cfg.') ? '' : `<div class="cfg-groupdesc">${esc(groupDesc)}</div>`}
            ${presetsHtml(g)}
            ${g.fields.map(f => fieldHtml(g.id, f) + (isBook && f.key === 'provider' ? bookConnHtml() : '')).join('')}
            ${modelsPickerHtml(g)}
            ${isBook ? agyPanelHtml() : ''}
        </div>`;
    }

    // Where the large model borrows its connection from another card, that card
    // is named here, with what it holds, in place of an address and a key that
    // would be ignored — two empty boxes that invite filling in.
    function bookConnHtml() {
        return `<div class="cfg-field cfg-book-conn" hidden>
            <label><span class="cfg-name">${esc(t('cfg.bookConn'))}</span></label>
            <div class="cfg-input"><span class="cfg-hint" id="cfg-book-conn-text"></span></div>
        </div>`;
    }

    // With agy the large model's card is a different card. There is no address,
    // key, temperature, timeout or rate to set — agy is signed in on its own and
    // keeps its own pace — so those rows go, and what is left is the choice of
    // model from agy's own list and how much of the subscription remains. The
    // rows are hidden rather than dropped: switching back brings them as they were.
    function agyPanelHtml() {
        return `<div class="cfg-agy-panel" hidden>
            <div class="cfg-field">
                <label for="cfg-agy-model"><span class="cfg-name">${esc(t('cfg.label.modelName'))}</span><span class="cfg-key">agy.model</span></label>
                <div class="cfg-input">
                    <select id="cfg-agy-model" data-orig="${esc(data.agy?.model || '')}"><option value="${esc(data.agy?.model || '')}">${esc(data.agy?.model || '—')}</option></select>
                    <button class="btn" type="button" id="cfg-agy-refresh">${esc(t('cfg.agyRefresh'))}</button>
                </div>
                <div class="cfg-desc">${esc(t('cfg.agyModelDesc'))}</div>
            </div>
            <div class="cfg-agy-quota" id="cfg-agy-quota"></div>
            <div class="cfg-desc cfg-agy-note">${esc(t('cfg.agyNote'))}</div>
        </div>`;
    }

    // What a person must decide to translate a book, and nothing else. Everything
    // omitted here has a working default that only matters once something has
    // gone wrong — and a page that shows bookCallTokenBudget to someone who just
    // wants a translation teaches them that settings are not for them.
    const SIMPLE_FIELDS = {
        logic_model: ['baseUrl', 'modelName'],
        google_model: ['apiKey', 'modelName'],
        groq_model: ['baseUrl', 'apiKey', 'modelName'],
        book_model: ['enabled', 'provider', 'baseUrl', 'apiKey', 'modelName', 'thinkingLevel'],
        translation: ['targetLanguage', 'langSuffix'],
    };
    const simpleOnly = (g) => SIMPLE_FIELDS[g.id]
        ? { ...g, fields: g.fields.filter(f => SIMPLE_FIELDS[g.id].includes(f.key)) }
        : g;

    const regularGroups = groups.filter(g => g.kind === 'model' && g.id !== 'book_model');
    const bookGroups = groups.filter(g => g.id === 'book_model');
    const bookField = (key) => bookGroups[0]?.fields.find(f => f.key === key);
    let bookProvider = bookField('provider')?.value || 'google';
    // One card of eleven unrelated numbers answered no question at all. Split by
    // what a person would actually be looking for; anything not listed here —
    // a setting added later — falls into the last card rather than vanishing.
    const PIPE_SECTIONS = [
        ['pipe.chunking', ['chunkBaseTokens', 'chunkOverflowTokens']],
        ['pipe.review', ['approvalScoreThreshold', 'redraftScoreThreshold', 'translationMaxRedrafts', 'translationMaxRetries']],
        ['pipe.glossary', ['consolidationBatchSize', 'consolidationMaxRetries', 'extractionMaxRetries']],
        ['pipe.book', ['bookCallTokenBudget', 'dossierMaxTokens']],
    ];
    const pipeline = groups.find(g => g.kind === 'pipeline');
    const pipeGroups = (() => {
        if (!pipeline) return [];
        const placed = new Set(PIPE_SECTIONS.flatMap(([, keys]) => keys));
        const cards = PIPE_SECTIONS
            .map(([id, keys]) => ({ id, kind: 'pipeline', fields: keys.map(k => pipeline.fields.find(f => f.key === k)).filter(Boolean) }))
            .filter(c => c.fields.length);
        const rest = pipeline.fields.filter(f => !placed.has(f.key));
        if (rest.length) cards.push({ id: 'pipe.other', kind: 'pipeline', fields: rest });
        return cards;
    })();
    const transGroups = groups.filter(g => g.kind === 'translation');
    // Not a translation setting and not a pipeline one: this card is about the
    // program, so it is shown in both modes rather than hidden behind advanced.
    const appGroups = groups.filter(g => g.kind === 'app');
    const providers = ['local', 'google', 'groq'];
    const activeProvider = data.activeProvider || 'local';
    let pickedProvider = activeProvider;
    // Show the same friendly label as each provider's card (e.g. "Custom (OpenAI-compatible)").
    const providerLabel = (p) => {
        const gid = Object.keys(groupProvider).find(k => groupProvider[k] === p);
        return gid ? t('cfg.group.' + gid) : p;
    };

    // What is still missing before a book can be translated. Checked from what
    // is filled in rather than by calling anything: three test calls on every
    // visit to this page would cost real quota to tell someone what they can
    // already see.
    function readiness(provider) {
        const gaps = [];
        const field = (gid, key) => groups.find(g => g.id === gid)?.fields.find(f => f.key === key);
        const filled = (gid, key) => {
            const f = field(gid, key);
            return f ? (f.type === 'secret' ? !!f.set : String(f.value || '').trim() !== '') : false;
        };
        const needs = { local: ['baseUrl'], google: ['apiKey'], groq: ['baseUrl', 'apiKey'] };
        const gid = Object.keys(groupProvider).find(k => groupProvider[k] === provider);
        for (const key of needs[provider] || []) {
            if (!filled(gid, key)) gaps.push(t('cfg.label.' + key));
        }
        if (!filled(gid, 'modelName')) gaps.push(t('cfg.label.modelName'));
        return { gaps, gid };
    }

    function readyHtml(provider = activeProvider) {
        const { gaps, gid } = readiness(provider);
        const model = groups.find(g => g.id === gid)?.fields.find(f => f.key === 'modelName')?.value || '—';
        const bookOn = bookField('enabled')?.value !== false;
        const bookName = (bookProvider === 'agy' ? `agy · ${data.agy?.model || '—'}` : bookField('modelName')?.value) || '—';
        const rows = [
            `<div class="rd-row"><span class="rd-mark ${gaps.length ? 'bad' : 'ok'}">${gaps.length ? '✗' : '✓'}</span>
                ${esc(t('settings.rdTranslator', { where: providerLabel(provider), model }))}</div>`,
            `<div class="rd-row"><span class="rd-mark ${bookOn ? 'ok' : 'off'}">${bookOn ? '✓' : '—'}</span>
                ${esc(bookOn ? t('settings.rdBookOn', { model: bookName }) : t('settings.rdBookOff'))}</div>`,
            `<div class="rd-row"><span class="rd-mark ok">✓</span>
                ${esc(t('settings.rdLanguage', { lang: groups.find(g => g.id === 'translation')?.fields.find(f => f.key === 'targetLanguage')?.value || '—' }))}</div>`,
        ].join('');
        const verdict = gaps.length
            ? `<div class="rd-verdict bad">${esc(t('settings.rdMissing', { what: gaps.join(', ') }))}</div>`
            : `<div class="rd-verdict ok">${esc(t('settings.rdReady'))}</div>`;
        return `<div class="rd-title">${esc(t('settings.rdTitle'))}</div>${rows}${verdict}`;
    }

    // The two roles are asked the same question in the same shape: which provider
    // does this job. Everything about *how* to reach a provider stays on that
    // provider's own card, named once and pointed at twice.
    function roleCardHtml() {
        const gid = Object.keys(groupProvider).find(k => groupProvider[k] === activeProvider);
        const model = groups.find(g => g.id === gid)?.fields.find(f => f.key === 'modelName')?.value || '—';
        return `<div class="card cfg-group cfg-role" data-role="main">
            <div class="title"><span class="cfg-title-name">${esc(t('settings.roleMain'))}</span>
                <span class="cfg-test-area">
                    <button class="btn cfg-test" data-testid="role-main" data-group="${esc(gid)}" data-provider="${esc(activeProvider)}">${esc(t('settings.test'))}</button>
                    <span class="cfg-test-result" data-for="role-main"></span>
                </span>
            </div>
            <div class="cfg-groupdesc">${esc(t('settings.roleMainDesc'))}</div>
            <div class="cfg-field">
                <label for="cfg-active-provider"><span class="cfg-name">${esc(t('settings.whichProvider'))}</span></label>
                <div class="cfg-input">
                    <select id="cfg-active-provider">
                        ${providers.map(p => `<option value="${esc(p)}" ${p === activeProvider ? 'selected' : ''}>${esc(providerLabel(p))}</option>`).join('')}
                    </select>
                </div>
                <div class="cfg-desc" id="cfg-main-echo">${esc(t('settings.roleModelFrom', { model, where: providerLabel(activeProvider) }))}</div>
            </div>
        </div>`;
    }

    const modeSwitch = `
        <span class="cfg-mode">
            <button class="btn cfg-mode-btn ${simple ? 'sel' : ''}" data-mode="simple">${esc(t('settings.modeSimple'))}</button
            ><button class="btn cfg-mode-btn ${simple ? '' : 'sel'}" data-mode="advanced">${esc(t('settings.modeAdvanced'))}</button>
        </span>`;

    app.innerHTML = `
        <h2>${esc(t('settings.title'))}</h2>
        <div class="toolbar">
            <button id="cfg-save" class="primary">${esc(t('common.save'))}</button>
            <button id="cfg-reset" class="danger">${esc(t('settings.reset'))}</button>
            <span class="spacer"></span>
            ${helpLink('settings')}
            ${modeSwitch}
        </div>
        <div class="hint">${esc(t('settings.note'))}</div>
        ${simple ? `<div class="card readiness">${readyHtml()}</div>` : ''}
        <h3>${esc(t('settings.sectionRoles'))}</h3>
        <div class="hint">${esc(t('settings.sectionRolesHint'))}</div>
        <div class="cards cards-col">
            ${roleCardHtml()}
            ${bookGroups.map(g => groupHtml(simple ? simpleOnly(g) : g)).join('')}
        </div>
        <h3>${esc(t('settings.sectionProviders'))}</h3>
        <div class="hint">${esc(t('settings.sectionProvidersHint'))}</div>
        <div class="cards cards-col">${regularGroups.map(g => groupHtml(simple ? simpleOnly(g) : g)).join('')}</div>
        <h3>${esc(t('settings.sectionTranslation'))}</h3>
        <div class="cards cards-col">${transGroups.map(g => groupHtml(simple ? simpleOnly(g) : g)).join('')}</div>
        <h3>${esc(t('settings.sectionApp'))}</h3>
        <div class="cards cards-col">${appGroups.map(groupHtml).join('')}</div>
        ${simple ? `<div class="hint cfg-more">${esc(t('settings.moreInAdvanced'))}</div>`
                 : `<h3>${esc(t('settings.sectionPipeline'))}</h3>
        <div class="cards cards-col">${pipeGroups.map(groupHtml).join('')}</div>`}
    `;

    app.querySelectorAll('.cfg-mode-btn').forEach(btn => btn.addEventListener('click', () => {
        localStorage.setItem('prozetta.settings.mode', btn.dataset.mode);
        renderSettings();
    }));

    // Move the highlight as soon as the user picks a provider, before saving,
    // so it's obvious which card the choice points at.
    const highlightActive = (value) => document.querySelectorAll('.cfg-group[data-provider]')
        .forEach(card => card.classList.toggle('cfg-active', card.dataset.provider === value));
    document.getElementById('cfg-active-provider')?.addEventListener('change', (e) => {
        const value = e.target.value;
        highlightActive(value);
        pickedProvider = value;
        // Everything that named the old choice has to follow it, before saving:
        // the readiness panel, the line saying which model will be used, and the
        // Test button, which must reach the newly chosen provider rather than
        // the previous one.
        const strip = app.querySelector('.readiness');
        if (strip) strip.innerHTML = readyHtml(value);
        const gid = Object.keys(groupProvider).find(k => groupProvider[k] === value);
        const echo = document.getElementById('cfg-main-echo');
        if (echo) {
            const model = groups.find(g => g.id === gid)?.fields.find(f => f.key === 'modelName')?.value || '—';
            echo.textContent = t('settings.roleModelFrom', { model, where: providerLabel(value) });
        }
        const btn = app.querySelector('.cfg-test[data-testid="role-main"]');
        if (btn) { btn.dataset.group = gid; btn.dataset.provider = value; }
        const result = app.querySelector('.cfg-test-result[data-for="role-main"]');
        if (result) { result.className = 'cfg-test-result'; result.textContent = ''; }
    });

    // The same, for the provider the large model borrows its connection from.
    // Worth showing: with provider "google" the large model's key and address
    // come from the Google card, and which card that is should not have to be
    // worked out from memory.
    const bookProviderEl = document.getElementById(fieldId('book_model', 'provider'));
    bookProviderEl?.addEventListener('change', (e) => {
        bookProvider = e.target.value;
        document.querySelectorAll('.cfg-group[data-provider]').forEach(card =>
            card.classList.toggle('cfg-uses-book', card.dataset.provider === bookProvider));
        updateBookOwnFields();
    });

    // The card shows what works for the provider chosen, and hides the rest —
    // hidden, not dropped, so switching back brings the rows as they were.
    //   off:            the switch alone; nothing else is used.
    //   agy:            its own panel (model from agy's list, quota).
    //   'openai':       its own address and key.
    //   the three cards: the connection is borrowed, and named in one line.
    //   thinking level: Google only — the others never receive it.
    // The Google card's model list appears while the provider is Google.
    function updateBookOwnFields() {
        const enabledEl = document.getElementById(fieldId('book_model', 'enabled'));
        const on = !enabledEl || enabledEl.checked;
        const agy = bookProvider === 'agy';
        const own = bookProvider === 'openai';
        const google = bookProvider === 'google';
        const shows = key => {
            if (key === 'enabled') return true;
            if (!on) return false;
            if (key === 'provider') return true;
            if (agy) return false;
            if (key === 'baseUrl' || key === 'apiKey' || key === 'chatTokens') return own;
            if (key === 'thinkingLevel') return google;
            return true;
        };
        for (const f of bookGroups[0]?.fields || []) {
            const row = document.getElementById(fieldId('book_model', f.key))?.closest('.cfg-field');
            if (row) row.hidden = !shows(f.key);
        }
        const card = app.querySelector('.cfg-group[data-group="book_model"]');
        if (!card) return;
        const conn = card.querySelector('.cfg-book-conn');
        if (conn) conn.hidden = !on || agy || own;
        drawBookConn();
        const picker = card.querySelector('.cfg-models');
        if (picker) picker.hidden = !on || !google;
        const panel = card.querySelector('.cfg-agy-panel');
        if (panel) panel.hidden = !on || !agy;
        if (on && agy) loadAgyPanel();
    }

    /** "From the Google card · key set": where the connection comes from, and whether it is there. */
    function drawBookConn() {
        const el = document.getElementById('cfg-book-conn-text');
        const gid = Object.keys(groupProvider).find(k => groupProvider[k] === bookProvider);
        if (!el || !gid) return;
        const field = key => groups.find(g => g.id === gid)?.fields.find(f => f.key === key);
        const input = key => document.getElementById(fieldId(gid, key));
        const from = t('cfg.bookConnFrom', { card: t('cfg.group.' + gid) });
        let what;
        if (bookProvider === 'google') {
            const set = !!input('apiKey')?.value.trim() || !!field('apiKey')?.set;
            what = `<span class="${set ? '' : 'cfg-agy-low'}">${esc(t(set ? 'cfg.bookConnKeySet' : 'cfg.bookConnKeyUnset'))}</span>`;
        } else {
            const url = (input('baseUrl')?.value ?? field('baseUrl')?.value ?? '').trim();
            what = url ? esc(t('cfg.bookConnUrl', { url })) : `<span class="cfg-agy-low">${esc(t('cfg.bookConnNoUrl'))}</span>`;
        }
        el.innerHTML = `${esc(from)} · ${what}`;
    }
    // The line follows the card it names while that card is being edited.
    for (const gid of Object.keys(groupProvider)) {
        for (const key of ['apiKey', 'baseUrl']) document.getElementById(fieldId(gid, key))?.addEventListener('input', drawBookConn);
    }
    document.getElementById(fieldId('book_model', 'enabled'))?.addEventListener('change', updateBookOwnFields);

    let agyLoaded = false;
    let agyStatus = null;

    /** agy's models and quota, asked once per visit (both are free to ask). */
    async function loadAgyPanel(fresh = false) {
        if (agyLoaded && !fresh) return;
        agyLoaded = true;
        const sel = document.getElementById('cfg-agy-model');
        const quotaEl = document.getElementById('cfg-agy-quota');
        if (!sel || !quotaEl) return;
        quotaEl.textContent = t('cfg.agyChecking');
        let models;
        try {
            [models, agyStatus] = await Promise.all([
                api(fresh ? '/api/agy/models?fresh=1' : '/api/agy/models'),
                api(fresh ? '/api/agy?fresh=1' : '/api/agy'),
            ]);
        } catch (e) {
            quotaEl.textContent = t('common.error', { msg: e.message });
            return;
        }
        if (!models.installed || !agyStatus.installed) {
            quotaEl.innerHTML = `<span class="cfg-agy-low">${esc(t('cfg.agyMissing'))}</span>`;
            return;
        }
        const current = sel.value || sel.dataset.orig;
        const ids = models.models.map(m => m.id);
        // A saved model agy no longer offers stays listed, marked, rather than
        // being swapped for another behind the person's back.
        const list = ids.includes(current) || !current ? models.models : [{ id: current, name: t('cfg.agyGone') }, ...models.models];
        sel.innerHTML = list.map(m => `<option value="${esc(m.id)}" ${m.id === current ? 'selected' : ''}>${esc(m.name)} — ${esc(m.id)}</option>`).join('');
        if (!current && ids.length) sel.value = models.default && ids.includes(models.default) ? models.default : ids[0];
        drawAgyQuota();
    }

    /** What is left of the subscription, for the family of the model chosen. */
    function drawAgyQuota() {
        const quotaEl = document.getElementById('cfg-agy-quota');
        const model = document.getElementById('cfg-agy-model')?.value || '';
        if (!quotaEl || !agyStatus?.installed) return;
        const mine = /claude|gpt/i.test(model) ? /claude|gpt/i : /gemini/i;
        const rows = (agyStatus.quota || []).filter(q => mine.test(q.group)).map(q => {
            const which = /week/i.test(q.limit) ? t('chat.quotaWeek') : /five|5/i.test(q.limit) ? t('chat.quota5h') : q.limit;
            return `<div class="cfg-agy-q ${q.remaining < 20 ? 'cfg-agy-low' : ''}">
                <span class="cfg-agy-q-name">${esc(which)}</span>
                <span class="cfg-agy-bar"><span style="width:${Math.max(0, Math.min(100, q.remaining))}%"></span></span>
                <span>${q.remaining}%</span>
                ${q.resetsAt ? `<span class="cfg-hint">${esc(t('chat.quotaResets', { at: fmtDate(q.resetsAt) }))}</span>` : ''}
            </div>`;
        }).join('');
        const group = (agyStatus.quota || []).find(q => mine.test(q.group))?.group || '';
        quotaEl.innerHTML = `<div class="cfg-name">${esc(t('cfg.agyQuota', { group, version: agyStatus.version || '' }))}</div>${rows}`
            + (agyStatus.quotaFailed ? `<div class="cfg-agy-low">${esc(t('chat.quotaFailed'))}</div>` : '');
    }

    document.getElementById('cfg-agy-model')?.addEventListener('change', drawAgyQuota);
    document.getElementById('cfg-agy-refresh')?.addEventListener('click', () => loadAgyPanel(true));
    updateBookOwnFields();

    // The pipeline is shown as several cards but stored as one block, so a card
    // id has to be mapped back to where the value actually lives.
    const storeOf = (groupId) => groupId.startsWith('pipe.') ? 'pipeline' : groupId;

    // Collect only changed fields, so config.overrides.json stays minimal.
    function collectChanges() {
        const payload = {};
        for (const g of [...groups.filter(x => x.kind !== 'pipeline'), ...pipeGroups]) {
            for (const f of g.fields) {
                const el = document.getElementById(fieldId(g.id, f.key));
                if (!el) continue;
                const type = el.dataset.type;
                if (type === 'secret') {
                    if (el.value.trim() !== '') (payload[storeOf(g.id)] ||= {})[f.key] = el.value;
                    continue;
                }
                if (type === 'bool') {
                    if ((el.checked ? '1' : '') !== el.dataset.orig) (payload[storeOf(g.id)] ||= {})[f.key] = el.checked;
                    continue;
                }
                if (el.value !== el.dataset.orig) (payload[storeOf(g.id)] ||= {})[f.key] = el.value;
            }
        }
        const chosen = document.getElementById('cfg-active-provider')?.value ?? pickedProvider;
        if (chosen && chosen !== activeProvider) payload.activeProvider = chosen;
        const agyModel = document.getElementById('cfg-agy-model');
        if (agyModel?.value && agyModel.value !== agyModel.dataset.orig) payload.agy = { model: agyModel.value };
        return payload;
    }

    document.getElementById('cfg-save').addEventListener('click', async () => {
        try {
            await api('/api/config', { method: 'PUT', body: collectChanges() });
            toast(t('settings.saved'), 'ok');
            renderSettings();
        } catch (e) { toast(e.message, 'error'); }
    });

    document.getElementById('cfg-reset').addEventListener('click', async () => {
        if (!confirm(t('settings.resetConfirm'))) return;
        try {
            await api('/api/config/reset', { method: 'POST' });
            toast(t('settings.resetDone'), 'ok');
            renderSettings();
        } catch (e) { toast(e.message, 'error'); }
    });

    // --- Presets on the "another service" card ---
    //
    // Applying one is done by the server rather than by filling the form: a
    // preset carries the API key, and the page has never been told a key and has
    // no reason to start. It comes back as the whole settings payload, so the
    // page simply draws itself again with the new service in place.
    (function wirePresets() {
        const box = app.querySelector('.cfg-presets');
        if (!box) return;
        const pick = box.querySelector('[data-preset="pick"]');
        const del = box.querySelector('[data-preset="del"]');
        const url = `/api/config/presets?group=${encodeURIComponent(PRESET_GROUP)}`;

        const fill = (names) => {
            pick.innerHTML = `<option value="">${esc(t('settings.presetPick'))}</option>`
                + names.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
            del.disabled = true;
        };

        api(url).then(r => fill(r.names || [])).catch(() => { /* no presets, no row to fill */ });

        pick.addEventListener('change', async () => {
            const name = pick.value;
            del.disabled = !name;
            if (!name) return;
            try {
                await api('/api/config/presets/apply', { method: 'POST', body: { group: PRESET_GROUP, name } });
                toast(t('settings.presetApplied', { name }), 'ok');
                renderSettings();
            } catch (e) { toast(e.message, 'error'); }
        });

        box.querySelector('[data-preset="save"]').addEventListener('click', async () => {
            const name = (prompt(t('settings.presetNamePrompt'), pick.value || '') || '').trim();
            if (!name) return;
            const known = [...pick.options].some(o => o.value === name);
            if (known && !confirm(t('settings.presetOverwrite', { name }))) return;
            try {
                // Saved first, then remembered: a preset is a copy of what is
                // stored, and the key is only ever stored — the field for it is
                // empty on every visit by design.
                await api('/api/config', { method: 'PUT', body: collectChanges() });
                const r = await api('/api/config/presets', { method: 'POST', body: { group: PRESET_GROUP, name } });
                fill(r.names || []);
                pick.value = name;
                del.disabled = false;
                toast(t('settings.presetSaved', { name }), 'ok');
            } catch (e) { toast(e.message, 'error'); }
        });

        del.addEventListener('click', async () => {
            const name = pick.value;
            if (!name || !confirm(t('settings.presetDeleteConfirm', { name }))) return;
            try {
                const r = await api('/api/config/presets', { method: 'DELETE', body: { group: PRESET_GROUP, name } });
                fill(r.names || []);
                toast(t('settings.presetDeleted', { name }), 'ok');
            } catch (e) { toast(e.message, 'error'); }
        });
    })();

    // Read all current (unsaved) form values for one provider group.
    function collectGroupValues(groupId) {
        const g = groups.find(x => x.id === groupId);
        const out = {};
        if (!g) return out;
        for (const f of g.fields) {
            const el = document.getElementById(fieldId(groupId, f.key));
            if (!el) continue;
            out[f.key] = el.dataset.type === 'bool' ? el.checked : el.value;
        }
        return out;
    }

    app.querySelectorAll('.cfg-test').forEach(btn => {
        btn.addEventListener('click', async () => {
            const groupId = btn.dataset.group;
            const resultEl = app.querySelector(`.cfg-test-result[data-for="${btn.dataset.testid}"]`);
            btn.disabled = true;
            resultEl.className = 'cfg-test-result';
            resultEl.textContent = t('settings.testing');
            resultEl.removeAttribute('title');
            try {
                const r = await api('/api/config/test', {
                    method: 'POST',
                    body: {
                        group: groupId, provider: btn.dataset.provider, values: collectGroupValues(groupId),
                        agyModel: groupId === 'book_model' ? document.getElementById('cfg-agy-model')?.value || undefined : undefined,
                    },
                });
                if (r.ok) {
                    resultEl.classList.add('ok');
                    resultEl.textContent = t('settings.testOk', { ms: r.latencyMs });
                    resultEl.title = r.reply || '';
                } else {
                    resultEl.classList.add('err');
                    resultEl.textContent = t('settings.testFail');
                    resultEl.title = r.error || '';
                }
            } catch (e) {
                resultEl.classList.add('err');
                resultEl.textContent = t('settings.testFail');
                resultEl.title = e.message;
            } finally {
                btn.disabled = false;
            }
        });
    });

    // --- Google model picker: load available models from the live API. ---
    // Compact token count for labels: 1048576 → "1M", 65536 → "64k".
    const fmtTokens = (n) => {
        if (n == null) return '?';
        if (n >= 1e6) return `${+(n / 1e6).toFixed(n % 1e6 ? 1 : 0)}M`;
        if (n >= 1e3) return `${Math.round(n / 1e3)}k`;
        return String(n);
    };
    // Compact count for rate limits: 250000 → "250K", 14400 → "14.4K", 500 → "500".
    const fmtNum = (n) => {
        if (n == null) return '?';
        if (n >= 1e6) return `${+(n / 1e6).toFixed(n % 1e6 ? 1 : 0)}M`;
        if (n >= 1e3) return `${+(n / 1e3).toFixed(n % 1e3 ? 1 : 0)}K`;
        return String(n);
    };

    app.querySelectorAll('.cfg-models').forEach(box => {
        const groupId = box.dataset.group;
        const btn = box.querySelector('.cfg-load-models');
        const statusEl = box.querySelector('.cfg-models-status');
        const select = box.querySelector('.cfg-models-select');
        const infoEl = box.querySelector('.cfg-models-info');
        const freeOnlyEl = box.querySelector('.cfg-models-freeonly');
        const freeOnlyLabel = box.querySelector('.cfg-freeonly');
        const modelInput = document.getElementById(fieldId(groupId, 'modelName'));

        let loaded = [];
        let freeAsOf = '';

        const showInfo = (m) => {
            if (!m) { infoEl.innerHTML = ''; return; }
            const badges = [];
            if (m.thinking) badges.push(`<span class="badge mdl-badge" title="${esc(t('settings.thinkingHint'))}">${esc(t('settings.badgeThinking'))}</span>`);
            if (m.caching) badges.push(`<span class="badge mdl-badge" title="${esc(t('settings.cachingHint'))}">${esc(t('settings.badgeCaching'))}</span>`);
            if (m.batch) badges.push(`<span class="badge mdl-badge">${esc(t('settings.badgeBatch'))}</span>`);
            if (m.maxTemperature != null) badges.push(`<span class="badge mdl-badge">${esc(t('settings.badgeMaxTemp', { t: m.maxTemperature }))}</span>`);
            const limits = t('settings.modelLimits', {
                input: (m.inputTokenLimit ?? 0).toLocaleString(),
                output: (m.outputTokenLimit ?? 0).toLocaleString(),
            });
            const fl = m.freeLimits;
            const freeLine = fl
                ? `<span class="mdl-free">${esc(t('settings.freeLimits', {
                    rpm: fl.rpm, tpm: fmtNum(fl.tpm), rpd: fl.rpd, asOf: freeAsOf,
                }))}</span>`
                : `<span class="mdl-free mdl-free-unknown">${esc(t('settings.freeUnknown'))}</span>`;
            // For the large model, the window against what one call may send:
            // a model whose window is smaller cannot take the request the
            // budget allows, and that is better learnt here than mid-book.
            const budget = Number(pipeline?.fields.find(f => f.key === 'bookCallTokenBudget')?.value) || 0;
            const small = groupId === 'book_model' && budget && m.inputTokenLimit && m.inputTokenLimit < budget
                ? `<span class="mdl-free cfg-agy-low">${esc(t('settings.windowBelowBudget', { budget: budget.toLocaleString() }))}</span>` : '';
            infoEl.innerHTML =
                small +
                (badges.length ? `<span class="mdl-badges">${badges.join('')}</span>` : '') +
                `<span class="mdl-limits">${esc(limits)}</span>` +
                freeLine +
                (m.description ? `<span class="mdl-desc">${esc(m.description)}</span>` : '');
        };

        // Option label: model id + token window, plus the two Free-tier numbers
        // that actually decide usability (RPM and the daily cap) when known.
        const optLabel = (m) => {
            let s = `${m.name} · ctx ${fmtTokens(m.inputTokenLimit)}/out ${fmtTokens(m.outputTokenLimit)}`;
            if (m.freeLimits) s += ` · free ${m.freeLimits.rpm}rpm/${m.freeLimits.rpd}rpd`;
            return s;
        };

        // (Re)build the dropdown from `loaded`, honoring the "free only" filter.
        const renderOptions = () => {
            const list = freeOnlyEl.checked ? loaded.filter(m => m.freeLimits) : loaded;
            if (list.length === 0) {
                select.hidden = true;
                showInfo(null);
                statusEl.className = 'cfg-models-status cfg-hint';
                statusEl.textContent = freeOnlyEl.checked ? t('settings.modelsNoneFiltered') : t('settings.modelsNone');
                return;
            }
            const current = modelInput ? modelInput.value.trim() : '';
            select.innerHTML = list.map(m =>
                `<option value="${esc(m.name)}" ${m.name === current ? 'selected' : ''}>${esc(optLabel(m))}</option>`
            ).join('');
            select.hidden = false;
            statusEl.className = 'cfg-models-status cfg-hint';
            statusEl.textContent = t('settings.modelsLoaded', { n: list.length });
            showInfo(list.find(m => m.name === select.value));
        };

        btn.addEventListener('click', async () => {
            btn.disabled = true;
            statusEl.className = 'cfg-models-status cfg-hint';
            statusEl.textContent = t('settings.loadingModels');
            try {
                // The large model's list is Google's, asked with the Google card's key.
                const keyEl = document.getElementById(fieldId(groupId === 'book_model' ? 'google_model' : groupId, 'apiKey'));
                const apiKey = keyEl ? keyEl.value.trim() : '';
                const r = await api('/api/config/google/models', { method: 'POST', body: { apiKey } });
                loaded = r.models || [];
                freeAsOf = r.freeAsOf || '';
                if (loaded.length === 0) {
                    statusEl.textContent = t('settings.modelsNone');
                    select.hidden = true;
                    freeOnlyLabel.hidden = true;
                    return;
                }
                freeOnlyLabel.hidden = false;
                renderOptions();
            } catch (e) {
                statusEl.classList.add('err');
                statusEl.textContent = t('settings.modelsFail');
                statusEl.title = e.message;
                select.hidden = true;
            } finally {
                btn.disabled = false;
            }
        });

        freeOnlyEl.addEventListener('change', renderOptions);

        select.addEventListener('change', () => {
            const m = loaded.find(x => x.name === select.value);
            if (modelInput && select.value) modelInput.value = select.value;
            showInfo(m);
        });
    });
}

// ============================================================
// Language switcher
// ============================================================

function initLangSwitcher() {
    const settingsLink = document.getElementById('settings-link');
    if (settingsLink) settingsLink.title = t('nav.settings');

    const sel = document.getElementById('lang-select');
    if (!sel) return;
    sel.title = t('header.lang');
    sel.innerHTML = Object.entries(i18n.langs)
        .map(([code, meta]) => `<option value="${esc(code)}">${esc(meta.name)}</option>`).join('');
    sel.value = i18n.getLang();
    sel.addEventListener('change', () => {
        i18n.setLang(sel.value);
        sel.title = t('header.lang');
        if (settingsLink) settingsLink.title = t('nav.settings');
        renderVersion();   // its tooltip is written in the interface language
        route(); // re-render current view in the new language
    });
}

// --- Go ---
initLangSwitcher();
renderVersion();
route();
