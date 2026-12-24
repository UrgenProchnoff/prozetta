// The command-line agents: is each there, its models, what is left of its quota.
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import config from '../../src_v4/config.js';
import { AGENTS } from '../../src_v4/core/cli_agents.js';
import { claudeEnv } from '../../src_v4/core/claude_chat.js';
import { app } from '../app.js';

/**
 * How long a quota and a list of models are kept. Every `agy -p /quota` starts
 * agy, which renews its hour-long sign-in when due; should Google not answer
 * then, agy opens a browser sign-in instead of failing. So it is asked seldom:
 * on opening a card, after a turn the agent carried, and on Refresh.
 */
const TTL = 600000;

/** Run an agent in an empty folder; `input` goes to its stdin. Resolves to { missing } | { failed } | { stdout }. */
function run(agent, args, { input = '', env = process.env } = {}) {
    const cwd = path.join(os.tmpdir(), `prozetta-${agent}`);
    fs.mkdirSync(cwd, { recursive: true });
    return new Promise((resolve) => {
        let stdout = '';
        const child = spawn(config[agent]?.bin || agent, args, { cwd, env, timeout: 60000, stdio: ['pipe', 'pipe', 'ignore'] });
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', (d) => { stdout += d; });
        child.stdin.on('error', () => {});
        child.on('error', (e) => resolve(e.code === 'ENOENT' ? { missing: true } : { failed: e.message }));
        child.on('close', (code) => resolve(code === 0 ? { stdout } : { failed: `code ${code}` }));
        child.stdin.end(input);
    });
}

/** "Gemini Models<TAB>Weekly Limit Remaining<TAB>16%<TAB>2026-12-08T08:00:48Z", a line per limit. */
export function parseAgyQuota(text) {
    return text.split('\n').map(l => l.split('\t')).filter(c => c.length >= 3 && /%$/.test(c[2].trim())).map(c => ({
        group: c[0].trim(), limit: /week/i.test(c[1]) ? 'week' : /five|5/i.test(c[1]) ? '5h' : c[1].trim(),
        remaining: Number(c[2].trim().replace('%', '')),
        resetsAt: c[3] && !c[3].startsWith('1970') ? c[3].trim() : null,
    }));
}

/** "Dec 28, 9:30pm (UTC)" as an ISO time, in the year that puts it nearest ahead; null for another form. */
function resetTime(text, now) {
    const m = /([A-Z][a-z]{2}) (\d{1,2}),? (?:at )?(\d{1,2})(?::(\d\d))?\s?(am|pm) \(UTC\)/.exec(text);
    if (!m) return null;
    const hour = (Number(m[3]) % 12) + (m[5] === 'pm' ? 12 : 0);
    const year = new Date(now).getUTCFullYear();
    for (const y of [year, year + 1]) {
        const at = Date.parse(`${m[2]} ${m[1]} ${y} ${hour}:${m[4] || '00'}:00 UTC`);
        if (at > now - 86400000) return new Date(at).toISOString();
    }
    return null;
}

/** "Current week (all models): 7% used · … · resets Dec 28, 9pm (UTC)", a line per limit: what is spent, turned into what is left. */
export function parseClaudeUsage(text, now = Date.now()) {
    return text.split('\n').map((line) => {
        const m = /^Current (session|week)(?: \(([^)]+)\))?: (\d+)% used/.exec(line.trim());
        if (!m) return null;
        const of = m[2] && m[2] !== 'all models' ? ` (${m[2]})` : '';
        return { group: 'Claude', limit: m[1] === 'session' ? '5h' : of ? `week${of}` : 'week', remaining: 100 - Number(m[3]), resetsAt: resetTime(line, now) };
    }).filter(Boolean);
}

/** The models of an `initialize` answer, each with the reasoning levels it has. */
export function parseClaudeModels(stdout) {
    for (const line of stdout.split('\n')) {
        let e;
        try { e = JSON.parse(line); } catch { continue; }
        const models = e.type === 'control_response' && e.response?.response?.models;
        if (!models) continue;
        const seen = new Set();
        return models.filter(m => m.value !== 'default')
            .map(m => ({ id: m.resolvedModel || m.value, name: m.displayName || m.value, efforts: m.supportedEffortLevels || [] }))
            .filter(m => !seen.has(m.id) && seen.add(m.id));
    }
    return [];
}

const CLAUDE_BARE = ['-p', '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence'];

/** What each agent is asked, none of it costing quota: `quota` resolves to a list or null when it gave none. */
const ASK = {
    agy: {
        async quota() {
            const { stdout } = await run('agy', ['-p', '/quota']);
            return stdout === undefined ? null : parseAgyQuota(stdout);
        },
        // "gemini-4-neon-high<TAB>Gemini 4 Neon (High)": the level is in the name.
        async models() {
            const r = await run('agy', ['models']);
            return r.stdout === undefined ? r : { models: r.stdout.split('\n').map(l => l.split('\t'))
                .filter(c => c.length >= 2 && /^[\w.:-]+$/.test(c[0].trim())).map(c => ({ id: c[0].trim(), name: c[1].trim(), efforts: [] })) };
        },
    },
    claude: {
        async quota() {
            // Times are printed in the zone of the machine: asked for in one that can be read.
            const { stdout } = await run('claude', [...CLAUDE_BARE, '--output-format', 'json', '/usage'], { env: { ...claudeEnv(), TZ: 'UTC' } });
            try {
                const quota = parseClaudeUsage(JSON.parse(stdout).result);
                return quota.length ? quota : null;
            } catch { return null; }
        },
        async models() {
            const r = await run('claude', [...CLAUDE_BARE, '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'], {
                env: claudeEnv(),
                input: JSON.stringify({ type: 'control_request', request_id: 'models', request: { subtype: 'initialize' } }) + '\n',
            });
            return r.stdout === undefined ? r : { models: parseClaudeModels(r.stdout) };
        },
    },
};

const versions = {};    // asked once while the server runs, a missing agent again with the quota

async function status(agent) {
    if (!versions[agent]) {
        const r = await run(agent, ['--version']);
        if (r.stdout === undefined) return { installed: false };
        versions[agent] = /\d+(\.\d+)+/.exec(r.stdout)?.[0] || r.stdout.trim();
    }
    const quota = await ASK[agent].quota();
    // No quota: no connection, or it wants a sign-in. Not asked again until the
    // cache runs out or Refresh is pressed.
    return { installed: true, version: versions[agent], quotaFailed: quota === null, quota: quota || [] };
}

async function models(agent) {
    const r = await ASK[agent].models();
    return { installed: !r.missing, models: r.models || [], error: r.failed || null };
}

/** An answer kept for TTL; callers that come while it is being asked wait on the same asking. */
function kept(ask) {
    const cache = {};
    const asking = {};
    return async (agent, fresh) => {
        if (!fresh && cache[agent] && Date.now() - cache[agent].at < TTL) return cache[agent].data;
        asking[agent] ||= ask(agent).finally(() => { delete asking[agent]; });
        const data = await asking[agent];
        cache[agent] = { at: Date.now(), data };
        return data;
    };
}
const askStatus = kept(status);
const askModels = kept(models);

const answer = (ask) => async (req, res) => {
    const { agent } = req.params;
    if (!AGENTS.includes(agent)) return res.status(404).json({ error: `No agent "${agent}"` });
    try {
        // The settings' own choice is read now, not kept with the answer.
        const { model = null, effort = null } = config[agent] || {};
        res.json({ ...await ask(agent, req.query.fresh === '1'), model, effort });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
};

app.get('/api/agents/:agent', answer(askStatus));
app.get('/api/agents/:agent/models', answer(askModels));
