/* Version and changelog in the footer, the changelog page and the help articles. */

import { app, esc, api, fmtDate, fmtDay, setCrumbs, crumbHome } from '../ui/core.js';
import { t, i18n } from '../i18n.js';

// Shown in the footer of every page. The commit is what identifies a build —
// the package version moves rarely, the code moves daily — and the plus sign
// says the working tree has edits, so this instance matches no commit exactly.
export async function renderVersion() {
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
export async function renderHelp(topic) {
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


export async function renderChangelog() {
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
