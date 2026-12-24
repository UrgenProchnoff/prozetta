import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAgyQuota, parseClaudeUsage, parseClaudeModels } from '../src_gui/routes/agents.js';
import { toolArgs } from '../src_gui/routes/chat.js';
import { bookRouteOf } from '../src_gui/helpers.js';

test('what is left is read off each agent\'s own words', () => {
    assert.deepEqual(parseAgyQuota('Gemini Models\tWeekly Limit Remaining\t16%\t2026-12-08T08:00:48Z\nClaude and GPT\tFive Hour Limit Remaining\t100%\t1970-01-01T00:00:00Z\nnoise'), [
        { group: 'Gemini Models', limit: 'week', remaining: 16, resetsAt: '2026-12-08T08:00:48Z' },
        { group: 'Claude and GPT', limit: '5h', remaining: 100, resetsAt: null },
    ]);
    const now = Date.parse('2026-12-30T10:00:00Z');
    assert.deepEqual(parseClaudeUsage('You are using your subscription\n\nCurrent session: 1% used · 10m of 5h · resets Dec 30, 12:30pm (UTC)\n' +
        'Current week (all models): 7% used · day 3 of 7 · resets Jan 2, 9pm (UTC)\nCurrent week (Opus): 40% used · resets soon', now), [
        { group: 'Claude', limit: '5h', remaining: 99, resetsAt: '2026-12-30T12:30:00.000Z' },
        { group: 'Claude', limit: 'week', remaining: 93, resetsAt: '2027-01-02T21:00:00.000Z' },
        { group: 'Claude', limit: 'week (Opus)', remaining: 60, resetsAt: null },
    ]);
    assert.deepEqual(parseClaudeUsage('Please sign in'), []);
});

test('claude\'s models: under their full names, once each, with their levels', () => {
    const line = JSON.stringify({ type: 'control_response', response: { response: { models: [
        { value: 'default', resolvedModel: 'claude-a', displayName: 'Default' },
        { value: 'a', resolvedModel: 'claude-a', displayName: 'A', supportedEffortLevels: ['low', 'high'] },
        { value: 'claude-a', resolvedModel: 'claude-a', displayName: 'A again' },
        { value: 'claude-b', displayName: 'B' },
    ] } } });
    assert.deepEqual(parseClaudeModels(`not json\n${line}\n`), [
        { id: 'claude-a', name: 'A', efforts: ['low', 'high'] }, { id: 'claude-b', name: 'B', efforts: [] }]);
    assert.deepEqual(parseClaudeModels(''), []);
});

test('the agent chosen reaches the tool and the whole-book call, and no other name does', () => {
    const args = toolArgs('batch', 'run', 'Book', { via: 'cli', agent: 'claude', model: 'claude-a', effort: 'low' });
    assert.equal(args[args.indexOf('--agent') + 1], 'claude');
    assert.throws(() => toolArgs('batch', 'run', 'Book', { via: 'cli', agent: 'sh' }), /takes agy or claude/);
    const cfg = { book_model: { provider: 'claude' } };
    assert.equal(bookRouteOf({ via: 'cli' }, cfg).agent, 'claude');
    assert.equal(bookRouteOf({ via: 'cli', agent: 'agy' }, cfg).agent, 'agy');
    assert.equal(bookRouteOf({ via: 'api', agent: 'claude' }, cfg).agent, undefined);
    assert.throws(() => bookRouteOf({ via: 'cli', agent: 'sh' }, cfg), /route.agent/);
    assert.throws(() => bookRouteOf({ via: 'cli', effort: '--x' }, cfg), /not a level/);
});
