/* The project list. */

import { app, esc, api, toast, fmtDate, fmtNum, setCrumbs, setHelp } from '../ui/core.js';
import { t } from '../i18n.js';
import { ask, askFields } from '../ui/dialog.js';

export async function renderDashboard() {
    setCrumbs(esc(t('nav.projects')));
    setHelp('projects');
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
                ${p.byChunk ? `<span class="badge" title="${esc(t('dash.extractedTitle'))}">${esc(t('dash.extracted', { done: p.extracted, total: p.total }))}</span>` : ''}
            </div>
            ${p.metadata?.usage?.totalCalls ? `<div class="meta usage-line" title="${esc(t('usage.cardTitle'))}">${esc(t('usage.cardLine', { calls: fmtNum(p.metadata.usage.totalCalls), tokens: fmtNum(p.metadata.usage.totalTokens) }))}</div>` : ''}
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
            <div class="title">${esc(b.prefix)}</div>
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
        const answer = await askFields({
            text: t('dash.clonePromptLang'), confirm: t('dlg.create'),
            fields: [{ label: t('mon.targetLangLabel'), required: true }, { label: t('dash.clonePromptSuffix'), required: true }],
        });
        if (!answer) return;
        const [language, suffix] = answer;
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
        if (!await ask({ text: t('dash.deleteConfirm', { prefix }), confirm: t('dlg.delete'), danger: true })) return;
        try {
            await api(`/api/projects/${encodeURIComponent(prefix)}/delete`, { method: 'POST' });
            toast(t('dash.deleteDone', { prefix }), 'ok');
            renderDashboard();
        } catch (err) {
            toast(err.message, 'error');
        }
    }));
}
