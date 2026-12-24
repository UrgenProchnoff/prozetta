/* Settings (config.js via config.overrides.json). */

import { app, esc, api, toast, fmtDate, setCrumbs, crumbHome, setHelp } from '../ui/core.js';
import { t } from '../i18n.js';
import { ask, askFields } from '../ui/dialog.js';
import { CLI_AGENTS, quotaFor, quotaName } from '../ui/delivery.js';
import { translatorGaps, PROVIDER_GROUP } from '../ui/readiness.js';

export async function renderSettings() {
    setCrumbs(`${crumbHome()} / ${esc(t('settings.title'))}`);
    setHelp('settings');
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
            // How a book's large-model requests go until it chooses: through a
            // CLI agent or by API. Stored as book_model.provider — an agent, or the
            // API provider, which is then the next field's choice too. The
            // stored field is kept, hidden, and follows the two visible ones.
            const via = isAgent(f.value) ? f.value : 'api';
            input = `<select id="cfg-book-via">
                    ${CLI_AGENTS.map(a => `<option value="${a}" ${via === a ? 'selected' : ''}>${esc(t('settings.viaCli'))}: ${a}</option>`).join('')}
                    <option value="api" ${via === 'api' ? 'selected' : ''}>${esc(t('settings.viaApi'))}</option>
                </select>
                <select id="${id}" data-type="string" data-orig="${esc(f.value)}" hidden>${BOOK_PROVIDERS.map(v =>
                    `<option value="${esc(v)}" ${f.value === v ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>${hint}`;
        } else if (groupId === 'book_model' && f.key === 'apiProvider') {
            // A free-text provider name is a typo waiting to happen, and the
            // failure it produces ("Invalid provider in book_model: gugle")
            // arrives only when a book pass is run, long after the mistake.
            const current = bookField('provider')?.value;
            const shown = current && !isAgent(current) ? current : (f.value || 'google');
            // With an agent and nothing stored, Google is what is in effect: saving it
            // unchanged writes nothing.
            const orig = f.value || (isAgent(current) ? 'google' : '');
            input = `<select id="${id}" data-type="string" data-orig="${esc(orig)}">${API_PROVIDERS.map(v =>
                `<option value="${esc(v)}" ${shown === v ? 'selected' : ''}>${esc(providerName(v))}</option>`).join('')}</select>${hint}`;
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
    // The command-line agents too: on a subscription, with no address or key.
    const API_PROVIDERS = ['google', 'local', 'groq', 'openai'];
    const BOOK_PROVIDERS = [...API_PROVIDERS, ...CLI_AGENTS];
    const isAgent = (p) => CLI_AGENTS.includes(p);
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
            ${g.fields.map(f => fieldHtml(g.id, f)
                + (isBook && f.key === 'provider' ? `<div class="cfg-desc cfg-book-agent" hidden>${esc(t('settings.bookAgentModel'))}</div>` : '')
                + (isBook && f.key === 'apiProvider' ? bookConnHtml() : '')).join('')}
            ${modelsPickerHtml(g)}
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

    // The command-line agents, a provider card like the others: for each,
    // whether it is there, its default model, and how much of the subscription
    // remains. There is no address, key, timeout or rate to set — an agent is
    // signed in on its own and keeps its own pace.
    const agentDefaults = data.agents || {};
    function cliAgentsCardHtml() {
        return `<div class="card cfg-group cfg-agents" data-group="agents">
            <div class="title"><span class="cfg-title-name">${esc(t('settings.cliAgents'))}</span></div>
            <div class="cfg-groupdesc">${esc(t('settings.cliAgentsDesc'))}</div>
            ${CLI_AGENTS.map(agentPanelHtml).join('')}
        </div>`;
    }

    function agentPanelHtml(id) {
        const { model, effort } = agentDefaults[id] || {};
        const select = (key, value) => `<select id="cfg-${id}-${key}" data-orig="${esc(value || '')}"><option value="${esc(value || '')}">${esc(value || '—')}</option></select>`;
        return `<div class="cfg-name cfg-agent-name">${id}</div>
        <div class="cfg-agent-panel" data-agent="${id}">
            <div class="cfg-field">
                <label for="cfg-${id}-model"><span class="cfg-name">${esc(t('cfg.label.modelName'))}</span><span class="cfg-key">${id}.model</span></label>
                <div class="cfg-input">
                    ${select('model', model)}
                    <button class="btn" type="button" data-agent-refresh="${id}">${esc(t('cfg.agentRefresh'))}</button>
                </div>
                <div class="cfg-desc">${esc(t('cfg.agentModelDesc.' + id))}</div>
            </div>
            ${effort ? `<div class="cfg-field">
                <label for="cfg-${id}-effort"><span class="cfg-name">${esc(t('cfg.label.thinkingLevel'))}</span><span class="cfg-key">${id}.effort</span></label>
                <div class="cfg-input">${select('effort', effort)}</div>
            </div>` : ''}
            <div class="cfg-agent-quota" id="cfg-${id}-quota"></div>
            <div class="cfg-desc cfg-agent-note">${esc(t('cfg.agentNote.' + id))}</div>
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
        book_model: ['enabled', 'provider', 'apiProvider', 'baseUrl', 'apiKey', 'modelName', 'thinkingLevel'],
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

    // What is still missing before a book can be translated (ui/readiness.js,
    // which the monitor asks too).
    function readiness(provider) {
        return { gaps: translatorGaps(groups, provider), gid: PROVIDER_GROUP[provider] };
    }

    function readyHtml(provider = activeProvider) {
        const { gaps, gid } = readiness(provider);
        const model = groups.find(g => g.id === gid)?.fields.find(f => f.key === 'modelName')?.value || '—';
        const bookOn = bookField('enabled')?.value !== false;
        const bookName = (isAgent(bookProvider) ? `${bookProvider} · ${agentDefaults[bookProvider]?.model || '—'}` : bookField('modelName')?.value) || '—';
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
        <div class="cards cards-col">${regularGroups.map(g => groupHtml(simple ? simpleOnly(g) : g)).join('')}${cliAgentsCardHtml()}</div>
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
    const bookViaEl = document.getElementById('cfg-book-via');
    const bookApiEl = document.getElementById(fieldId('book_model', 'apiProvider'));
    // The API the large model uses: the stored provider, or with an agent the API one.
    const apiProvider = () => (isAgent(bookProvider) ? bookApiEl?.value || 'google' : bookProvider);
    function syncBookProvider() {
        bookProvider = isAgent(bookViaEl?.value) ? bookViaEl.value : bookApiEl?.value || 'google';
        if (bookProviderEl) bookProviderEl.value = bookProvider;
        // apiProvider is stored only while an agent is the way: otherwise it is the
        // provider itself, and an empty value keeps the file as it was.
        if (bookApiEl) bookApiEl.dataset.store = isAgent(bookProvider) ? '1' : '';
        document.querySelectorAll('.cfg-group[data-provider]').forEach(card =>
            card.classList.toggle('cfg-uses-book', card.dataset.provider === apiProvider()));
        updateBookOwnFields();
    }
    bookViaEl?.addEventListener('change', syncBookProvider);
    bookApiEl?.addEventListener('change', syncBookProvider);

    // The card shows what works for the provider chosen, and hides the rest —
    // hidden, not dropped, so switching back brings the rows as they were.
    //   off:            the switch alone; nothing else is used.
    //   an agent:       its own panel (model from its list, quota).
    //   'openai':       its own address and key.
    //   the three cards: the connection is borrowed, and named in one line.
    //   thinking level: Google only — the others never receive it.
    // The Google card's model list appears while the provider is Google.
    function updateBookOwnFields() {
        const enabledEl = document.getElementById(fieldId('book_model', 'enabled'));
        const on = !enabledEl || enabledEl.checked;
        // The API fields describe the API the large model uses, even while
        // the way by default is the agent: the API tab goes there.
        const own = apiProvider() === 'openai';
        const google = apiProvider() === 'google';
        const shows = key => {
            if (key === 'enabled') return true;
            if (!on) return false;
            if (key === 'provider' || key === 'apiProvider') return true;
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
        if (conn) conn.hidden = !on || own;
        drawBookConn();
        const picker = card.querySelector('.cfg-models');
        if (picker) picker.hidden = !on || !google;
        const agentLine = card.querySelector('.cfg-book-agent');
        if (agentLine) agentLine.hidden = !on || !isAgent(bookProvider);
    }

    /** "From the Google card · key set": where the connection comes from, and whether it is there. */
    function drawBookConn() {
        const el = document.getElementById('cfg-book-conn-text');
        const gid = Object.keys(groupProvider).find(k => groupProvider[k] === apiProvider());
        if (!el || !gid) return;
        const field = key => groups.find(g => g.id === gid)?.fields.find(f => f.key === key);
        const input = key => document.getElementById(fieldId(gid, key));
        const from = t('cfg.bookConnFrom', { card: t('cfg.group.' + gid) });
        let what;
        if (apiProvider() === 'google') {
            const set = !!input('apiKey')?.value.trim() || !!field('apiKey')?.set;
            what = `<span class="${set ? '' : 'cfg-agent-low'}">${esc(t(set ? 'cfg.bookConnKeySet' : 'cfg.bookConnKeyUnset'))}</span>`;
        } else {
            const url = (input('baseUrl')?.value ?? field('baseUrl')?.value ?? '').trim();
            what = url ? esc(t('cfg.bookConnUrl', { url })) : `<span class="cfg-agent-low">${esc(t('cfg.bookConnNoUrl'))}</span>`;
        }
        el.innerHTML = `${esc(from)} · ${what}`;
    }
    // The line follows the card it names while that card is being edited.
    for (const gid of Object.keys(groupProvider)) {
        for (const key of ['apiKey', 'baseUrl']) document.getElementById(fieldId(gid, key))?.addEventListener('input', drawBookConn);
    }
    document.getElementById(fieldId('book_model', 'enabled'))?.addEventListener('change', updateBookOwnFields);

    const agentState = {};    // { status, models } by agent

    /** An agent's models and quota, asked once per visit (both are free to ask). */
    async function loadAgentPanel(id, fresh = false) {
        const sel = document.getElementById(`cfg-${id}-model`);
        const quotaEl = document.getElementById(`cfg-${id}-quota`);
        if (!sel || !quotaEl) return;
        quotaEl.textContent = t('cfg.agentAsking', { agent: id });
        let models, status;
        try {
            [models, status] = await Promise.all([
                api(fresh ? `/api/agents/${id}/models?fresh=1` : `/api/agents/${id}/models`),
                api(fresh ? `/api/agents/${id}?fresh=1` : `/api/agents/${id}`),
            ]);
        } catch (e) {
            quotaEl.textContent = t('common.error', { msg: e.message });
            return;
        }
        agentState[id] = { status, models: models.models };
        if (!models.installed || !status.installed) {
            quotaEl.innerHTML = `<span class="cfg-agent-low">${esc(t('cfg.agentMissing', { agent: id }))}</span>`;
            return;
        }
        const current = sel.value || sel.dataset.orig;
        const ids = models.models.map(m => m.id);
        // A saved model no longer offered stays listed, marked, rather than
        // being swapped for another behind the person's back.
        const list = ids.includes(current) || !current ? models.models : [{ id: current, name: t('cfg.agentGone') }, ...models.models];
        sel.innerHTML = list.map(m => `<option value="${esc(m.id)}" ${m.id === current ? 'selected' : ''}>${esc(m.name)} — ${esc(m.id)}</option>`).join('');
        drawAgent(id);
    }

    /** The levels the chosen model has, and what is left of the subscription for it. */
    function drawAgent(id) {
        const { status, models } = agentState[id] || {};
        if (!status?.installed) return;
        const model = document.getElementById(`cfg-${id}-model`)?.value || '';
        const levelEl = document.getElementById(`cfg-${id}-effort`);
        const levels = models.find(m => m.id === model)?.efforts || [];
        if (levelEl) {
            const now = levelEl.value;
            // A level this model lacks stays, for the model it was set for.
            levelEl.innerHTML = [...new Set([...levels, now])].map(l => `<option value="${esc(l)}" ${l === now ? 'selected' : ''}>${esc(l)}</option>`).join('');
        }
        const quota = quotaFor(id, status.quota, model);
        const rows = quota.map(q => `<div class="cfg-agent-q ${q.remaining < 20 ? 'cfg-agent-low' : ''}">
                <span class="cfg-agent-q-name">${esc(quotaName(q.limit))}</span>
                <span class="cfg-agent-bar"><span style="width:${Math.max(0, Math.min(100, q.remaining))}%"></span></span>
                <span>${q.remaining}%</span>
                ${q.resetsAt ? `<span class="cfg-hint">${esc(t('chat.quotaResets', { at: fmtDate(q.resetsAt) }))}</span>` : ''}
            </div>`).join('');
        document.getElementById(`cfg-${id}-quota`).innerHTML =
            `<div class="cfg-name">${esc(t('cfg.agentQuota', { group: quota[0]?.group || '—', agent: id, version: status.version || '' }))}</div>${rows}`
            + (status.quotaFailed ? `<div class="cfg-agent-low">${esc(t('chat.quotaFailed.' + id))}</div>` : '');
    }

    for (const id of CLI_AGENTS) document.getElementById(`cfg-${id}-model`)?.addEventListener('change', () => drawAgent(id));
    app.querySelectorAll('[data-agent-refresh]').forEach(b => b.addEventListener('click', () => loadAgentPanel(b.dataset.agentRefresh, true)));
    syncBookProvider();
    CLI_AGENTS.forEach(id => loadAgentPanel(id));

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
                if (g.id === 'book_model' && f.key === 'apiProvider' && !el.dataset.store) continue;
                if (el.value !== el.dataset.orig) (payload[storeOf(g.id)] ||= {})[f.key] = el.value;
            }
        }
        const chosen = document.getElementById('cfg-active-provider')?.value ?? pickedProvider;
        if (chosen && chosen !== activeProvider) payload.activeProvider = chosen;
        for (const id of CLI_AGENTS) {
            for (const key of ['model', 'effort']) {
                const el = document.getElementById(`cfg-${id}-${key}`);
                if (el?.value && el.value !== el.dataset.orig) (payload[id] ||= {})[key] = el.value;
            }
        }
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
        if (!await ask({ text: t('settings.resetConfirm'), confirm: t('dlg.reset'), danger: true })) return;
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
            const answer = await askFields({ text: t('settings.presetNamePrompt'), confirm: t('dlg.save'),
                fields: [{ value: pick.value || '', required: true }] });
            const name = answer?.[0];
            if (!name) return;
            const known = [...pick.options].some(o => o.value === name);
            if (known && !await ask({ text: t('settings.presetOverwrite', { name }), confirm: t('dlg.replace'), danger: true })) return;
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
            if (!name || !await ask({ text: t('settings.presetDeleteConfirm', { name }), confirm: t('dlg.delete'), danger: true })) return;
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
                        agentModel: groupId === 'book_model' && isAgent(bookProvider) ? document.getElementById(`cfg-${bookProvider}-model`)?.value || undefined : undefined,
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
                ? `<span class="mdl-free cfg-agent-low">${esc(t('settings.windowBelowBudget', { budget: budget.toLocaleString() }))}</span>` : '';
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
