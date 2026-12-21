/**
 * How a chat's requests reach the model, as three tabs: by hand, through a
 * command-line agent, by API.
 *
 * The card under it (createChatRoute in ui/chat-route.js) builds requests and takes in
 * answers the same way whoever carried them, and asks this module
 * which way is chosen, whether it can send now, how large a chat it takes and
 * how much the next turn sends by API, and what to tell the tool about it. Adding a way to send, or another agent, stays in this file.
 *
 * The choice belongs to the book and is saved in the project; the size of a
 * chat belongs to the provider, and is saved in its settings. Until one is
 * made it is the agent if there is one, otherwise by hand: the API may cost
 * money, and is never chosen for anybody.
 */
import { esc, api, fmtDate, fmtNum } from './core.js';
import { t } from '../i18n.js';

const DELIVERY_TABS = [['manual', 'dv.manual'], ['cli', 'dv.cli'], ['api', 'dv.api']];

/** The command-line agents that can carry a chat. One so far; with two, the tab shows a list. */
const CLI_AGENTS = [{ id: 'agy', name: 'agy' }];

const API_PROVIDER_LABEL = {
    google: 'cfg.group.google_model', local: 'cfg.group.logic_model', groq: 'cfg.group.groq_model', openai: 'cfg.provider.openai',
};

/** A Google model with a smaller window than this holds no chat worth opening. */
const CHAT_MIN_WINDOW = 100000;

/**
 * @param {string} prefix  the project
 * @param {object} ctx     el — the card; chat() — GET /api/projects/:p/chat as last read; redraw()
 */
export function createDelivery(prefix, ctx) {
    let picked = null;         // what was chosen on this page; the project's own until then
    let agent = null;          // GET /api/agy
    let agentModels = [];      // GET /api/agy/models
    let google = null;         // { models } or { error }, once asked
    let cost = {};             // what the next turn sends: { key, text } as last counted
    let costTimer = null;
    let limitError = null;     // why the provider's limit was not saved

    const saved = () => picked || ctx.chat()?.delivery || {};
    // Until the book chooses, as the large model's settings send it; through
    // an agent that is not there, by hand.
    const via = () => {
        const v = saved().via || ctx.chat()?.api?.defaultVia || 'cli';
        return v === 'cli' && agent && !agent.installed && !saved().via ? 'manual' : v;
    };
    const apiInfo = () => ctx.chat()?.api || { providers: [] };
    const provider = () => apiInfo().providers.find(p => p.id === saved().provider)
        || apiInfo().providers.find(p => p.id === apiInfo().provider) || null;
    // A model of one provider means nothing at another, so they are kept apart.
    const modelKey = () => (via() === 'api' ? `api.${provider()?.id}` : `cli.${CLI_AGENTS[0].id}`);
    const settingsModel = () => (via() === 'api' ? provider()?.model : agent?.model) || '';
    const model = () => saved().models?.[modelKey()] || settingsModel();

    const limit = () => provider()?.own || apiInfo().common || 0;

    /** Set how large a chat the provider takes; nothing typed is the common limit. */
    async function setLimit(value) {
        const p = provider();
        const tokens = Math.max(0, Math.round(Number(value) || 0));
        if (!p || tokens === p.own) return ctx.redraw();
        try {
            await api('/api/config', { method: 'PUT', body: { [p.group]: { chatTokens: tokens } } });
            limitError = null;
            // The card may have been read anew meanwhile.
            const now = apiInfo().providers.find(x => x.id === p.id);
            if (now) now.own = tokens;
        } catch (e) { limitError = e.message; }
        ctx.redraw();
    }

    /** Record a choice. A job running keeps the project's file: the page keeps the choice then. */
    function choose(change) {
        picked = { via: via(), ...saved(), ...change };
        ctx.redraw();
        if (via() === 'api') loadGoogle();
        api(`/api/projects/${encodeURIComponent(prefix)}/chat/delivery`, { method: 'POST', body: picked }).catch(() => {});
    }

    async function loadGoogle() {
        if (google || provider()?.id !== 'google' || provider().missing) return;
        google = { models: [] };
        try { google = await api('/api/config/google/models', { method: 'POST', body: {} }); }
        catch (e) { google = { models: [], error: e.message }; }
        ctx.redraw();
    }

    async function loadAgent(fresh) {
        try { agent = await api(fresh ? '/api/agy?fresh=1' : '/api/agy'); } catch { agent = { installed: false }; }
        ctx.redraw();
        // The list comes after: `agy models` takes a few seconds the first time,
        // and the card need not wait for it.
        if (!agent.installed || agentModels.length) return;
        try { agentModels = (await api('/api/agy/models')).models || []; } catch { return; }
        ctx.redraw();
    }

    function costText(c, fix) {
        if (!c.chunks) return '';
        const what = t(fix ? 'dv.cost.fixes' : 'dv.cost.chunks', { chunks: c.chunks });
        const turn = c.newChat
            ? t(c.seeded ? 'dv.cost.newSeeded' : 'dv.cost.new', { sends: fmtNum(c.sends), what })
            : t('dv.cost.same', { sends: fmtNum(c.sends), n: c.epoch, chat: fmtNum(c.chat), what });
        return (c.summary ? t('dv.cost.summary', { sends: fmtNum(c.summary.sends), n: c.summary.epoch }) + ' ' : '') + turn;
    }

    /**
     * Say in the card's [data-dv="cost"] how much the next turn sends by API.
     * Which is not what one would guess: continuing a chat sends all of it, and
     * a new one opens with the book so far.
     *
     * @param {object|null} options  of the `batch run` the button would start; null says nothing
     * @param {string} stamp         changes when the book or the chat does
     */
    function showCost(options, stamp) {
        const say = (text) => { const slot = ctx.el.querySelector('[data-dv="cost"]'); if (slot) slot.textContent = text; };
        clearTimeout(costTimer);
        if (!options || via() !== 'api') { cost = {}; return say(''); }
        const key = JSON.stringify([options, limit(), stamp]);
        if (cost.key === key && cost.text !== undefined) return say(cost.text);
        cost = { key };
        say(t('dv.cost.counting'));
        costTimer = setTimeout(async () => {
            let text;
            try { text = costText(await api(`/api/projects/${encodeURIComponent(prefix)}/chat/preview`, { method: 'POST', body: { options } }), options.fix); }
            catch { text = null; }
            if (cost.key !== key) return;
            // Not counted — a job is running, say: asked again at the next redraw.
            cost = text === null ? {} : { key, text };
            say(text || '');
        }, 400);
    }

    /** Why the chosen way cannot send now, or null. */
    function problem() {
        if (via() === 'cli') return agent?.installed ? null : t(agent ? 'dv.agentMissing' : 'chat.agyChecking');
        if (via() === 'api') {
            const p = provider();
            return !p ? t('dv.noProvider') : p.missing ? t('dv.missing.' + p.missing, { provider: t(API_PROVIDER_LABEL[p.id]) }) : null;
        }
        return null;
    }

    // --- what the tab shows ---

    function modelList(list, current, starred) {
        // One no longer offered stays listed, marked, rather than swapped for
        // another behind the person's back.
        const all = list.some(m => m.id === current) || !current ? list
            : [{ id: current, name: list.length ? `${current} — ${t('cfg.agyGone')}` : current }, ...list];
        return `<select data-dv="model">${(all.length ? all : [{ id: '', name: '—' }]).map(m =>
            `<option value="${esc(m.id)}" title="${esc(m.title || m.id)}" ${m.id === current ? 'selected' : ''}>${esc(m.name)}${m.id === starred ? ' ★' : ''}</option>`).join('')}</select>`;
    }

    function quotaHtml() {
        const family = /claude|gpt/i.test(model()) ? /claude|gpt/i : /gemini/i;
        return (agent.quota || []).filter(q => family.test(q.group)).map(q => {
            const which = /week/i.test(q.limit) ? t('chat.quotaWeek') : /five|5/i.test(q.limit) ? t('chat.quota5h') : q.limit;
            return `<span class="${q.remaining < 20 ? 'chat-low' : ''}" title="${esc(q.resetsAt ? t('chat.quotaResets', { at: fmtDate(q.resetsAt) }) : '')}">${esc(which)} ${q.remaining}%</span>`;
        }).join(' · ');
    }

    function cliHtml() {
        if (!agent) return `<div class="cfg-hint">${esc(t('chat.agyChecking'))}</div>`;
        if (!agent.installed) return `<div class="chat-low">${esc(t('dv.agentMissing'))}</div>`;
        const quota = quotaHtml();
        // Claude through agy: measured on a 951 KB book, one call took about a
        // third of its weekly quota, and its tokenizer counts a text as ~1.7
        // times ours, so a chat sized for Gemini overflows its window. Said
        // where the model is chosen, before a book is sent.
        return `<div class="dv-row">
                ${CLI_AGENTS.length > 1
                    ? `<label>${esc(t('dv.agent'))} <select data-dv="agent">${CLI_AGENTS.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></label>`
                    : `<span class="cfg-hint">${esc(CLI_AGENTS[0].name)} ${esc(agent.version || '')}</span>`}
                ${quota ? `<span class="cfg-hint">${esc(t('chat.quota'))}: ${quota}</span>`
                    : agent.quotaFailed ? `<span class="chat-low">${esc(t('chat.quotaFailed'))}</span>` : ''}
                <span class="spacer"></span>
                <label>${esc(t('chat.model'))} ${modelList(agentModels, model(), agent.model)}</label>
            </div>
            ${/^(claude|gpt)/i.test(model()) ? `<div class="chat-low">${esc(t('chat.claudeWarn'))}</div>` : ''}`;
    }

    function apiHtml() {
        const p = provider();
        const why = problem();
        const models = (google?.models || []).filter(m => (m.inputTokenLimit || 0) >= CHAT_MIN_WINDOW)
            .map(m => ({ id: m.name, name: m.name, title: `${m.displayName || m.name} · ${fmtNum(m.inputTokenLimit)}` }));
        const modelField = p?.id === 'google' ? modelList(models, model(), p.model)
            : `<input data-dv="model" type="text" value="${esc(model())}" spellcheck="false">`;
        return `<div class="dv-row">
                <label>${esc(t('dv.provider'))} <select data-dv="provider">${apiInfo().providers.map(x =>
                    `<option value="${esc(x.id)}" ${x.id === p?.id ? 'selected' : ''}>${esc(t(API_PROVIDER_LABEL[x.id]))}${x.id === apiInfo().provider ? ' ★' : ''}</option>`).join('')}</select></label>
                <label>${esc(t('chat.model'))} ${modelField}</label>
                <label title="${esc(t('dv.limitTitle'))}">${esc(t('dv.limit'))} <input data-dv="limit" type="number" min="0" step="1000"
                    value="${p?.own || ''}" placeholder="${apiInfo().common || ''}" ${p ? '' : 'disabled'}></label>
                <span class="spacer"></span>
                <a class="cfg-hint" href="#/settings">${esc(t('dv.settings'))}</a>
            </div>
            ${why ? `<div class="chat-low">${esc(why)}</div>` : ''}
            ${google?.error && p?.id === 'google' ? `<div class="chat-low">${esc(t('dv.modelsFailed', { msg: google.error }))}</div>` : ''}
            ${limitError ? `<div class="chat-low">${esc(t('dv.limitFailed', { msg: limitError }))}</div>` : ''}
            <div class="cfg-hint">${esc(t('dv.apiHint', { limit: fmtNum(limit()) }))}</div>`;
    }

    function html() {
        const now = via();
        return `<div class="dv">
            <div class="dv-tabs" role="tablist" aria-label="${esc(t('dv.title'))}">
                ${DELIVERY_TABS.map(([id, label]) => `<button type="button" role="tab" data-via="${id}" aria-selected="${id === now}" title="${esc(t('dv.tabTitle.' + id))}">${esc(t(label))}</button>`).join('')}
            </div>
            <div class="dv-body" role="tabpanel">${
                now === 'manual' ? `<div class="cfg-hint">${esc(t('dv.manualHint'))}</div>` : now === 'cli' ? cliHtml() : apiHtml()}</div>
        </div>`;
    }

    ctx.el.addEventListener('click', (e) => {
        const tab = e.target.closest('[data-via]');
        if (tab && tab.dataset.via !== via()) choose({ via: tab.dataset.via });
    });
    ctx.el.addEventListener('change', (e) => {
        const what = e.target.dataset?.dv;
        const value = e.target.value?.trim();
        if (what === 'provider') choose({ provider: value });
        if (what === 'limit') setLimit(value);
        if (what === 'agent') choose({ agent: value });
        // The settings' own model is not recorded: changed there, it changes here.
        if (what === 'model') choose({ models: { ...saved().models, [modelKey()]: value === settingsModel() ? '' : value } });
    });

    return {
        via, html, problem,
        /** The size a chat may grow to by API, at the provider chosen. */
        limit,
        showCost,
        /** Whether the agent is installed: true, false, or null while not yet asked. */
        agentInstalled: () => (agent ? !!agent.installed : null),
        /** Nobody but a person can carry it. */
        manual: () => via() === 'manual',
        choose: (v) => { if (v !== via()) choose({ via: v }); },
        /** What the tool's `run` is told. */
        options: () => ({ via: via(), model: model() || undefined, ...(via() === 'api' ? { provider: provider()?.id } : {}) }),
        /** How a whole-book stage goes (POST /api/run's `route`); null by hand. */
        route: () => (via() === 'manual' ? null
            : { via: via(), model: model() || undefined, ...(via() === 'api' ? { provider: provider()?.id } : {}) }),
        /** The agent's state, and the model list of the tab that is open. `fresh` after a turn agy carried, for the quota. */
        async load(fresh = false) {
            if (via() === 'api') loadGoogle();
            if (!agent || (fresh && via() === 'cli')) await loadAgent(fresh);
        },
    };
}
