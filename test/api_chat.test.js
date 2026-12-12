import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import fs from 'fs';
import path from 'path';
import config from '../src_v4/config.js';
import { apiChat, usageOf, wasCut } from '../src_v4/core/api_chat.js';
import { sendPromptFiles, batchSettings, sendOptions, chatModel } from '../src_v4/core/chat_send.js';
import { buildTurn, emptySession, chatEstimate } from '../src_v4/core/batch_turns.js';
import { getPrompts } from '../src_v4/prompts.js';
import { llmManager } from '../src_v4/core/llm_client.js';
import { tempWorkDir, silenceConsole } from './helpers.js';

silenceConsole();

/**
 * An OpenAI-compatible service that answers "re: <last message>" and keeps
 * what it was asked. Its address goes where the large model's own endpoint is.
 */
async function service(t, answer = (body) => ({ text: `re: ${body.messages.at(-1).content}` })) {
    const asked = [];
    const server = http.createServer((req, res) => {
        let raw = '';
        req.on('data', d => { raw += d; });
        req.on('end', () => {
            const body = JSON.parse(raw);
            asked.push({ ...body, auth: req.headers.authorization });
            const { text, finish = 'stop' } = answer(body, asked.length);
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({
                id: 'x', object: 'chat.completion', created: 1, model: body.model,
                choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: finish }],
                usage: {
                    prompt_tokens: 100 * body.messages.length, completion_tokens: 30, total_tokens: 100 * body.messages.length + 30,
                    prompt_tokens_details: { cached_tokens: 100 * (body.messages.length - 1) },
                    completion_tokens_details: { reasoning_tokens: 20 },
                },
            }));
        });
    });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const saved = { ...config.book_model };
    const budget = config.pipeline.bookCallTokenBudget;
    Object.assign(config.book_model, {
        provider: 'openai', baseUrl: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'own-key', modelName: 'big', maxRPM: 0, maxOutputTokens: 65536, chatTokens: 0,
    });
    llmManager.chat = null;
    t.after(() => { Object.assign(config.book_model, saved); config.pipeline.bookCallTokenBudget = budget; llmManager.chat = null; server.close(); });
    return asked;
}

test('a chat by API sends what came before with every turn', async (t) => {
    const asked = await service(t);
    const seen = [];
    const { turns } = await apiChat(['two', 'three'], { history: [{ prompt: 'one', answer: 'first' }], onTurn: x => seen.push(x.index) });
    assert.deepEqual(asked[0].messages.map(m => [m.role, m.content]), [['user', 'one'], ['assistant', 'first'], ['user', 'two']]);
    assert.deepEqual(asked[1].messages.map(m => m.content), ['one', 'first', 'two', 're: two', 'three']);
    assert.equal(turns[1].response, 're: three');
    assert.deepEqual(seen, [0, 1]);
    // Cached input apart from the rest; the reasoning is not in the chat's size.
    assert.deepEqual(turns[1].usage, { input_tokens: 100, cache_read_tokens: 400, output_tokens: 30, thinking_tokens: 20, total_tokens: 530 });
    assert.equal(turns[1].context, 510);
});

test('a request over the limit is not sent', async (t) => {
    const asked = await service(t);
    await assert.rejects(apiChat(['word '.repeat(500)], { limit: 100 }), /over the limit/);
    assert.equal(asked.length, 0);
});

test('Google\'s thinking is the part of the total that is neither input nor answer', () => {
    assert.equal(usageOf({ usage_metadata: { input_tokens: 1000, output_tokens: 50, total_tokens: 1250, input_token_details: { cache_read: 900 } } }).thinking_tokens, 200);
    assert.equal(wasCut({ response_metadata: { finishReason: 'MAX_TOKENS' } }), true);
    assert.equal(wasCut({ response_metadata: { finish_reason: 'stop' } }), false);
});

test('prompt files by API go on from answers that came any other way', async (t) => {
    const asked = await service(t);
    const dir = tempWorkDir(t);
    const items = [1, 2, 3].map(n => ({ prompt: path.join(dir, `prompt_${n}.txt`), answer: path.join(dir, `answer_${n}.txt`) }));
    items.forEach((it, i) => fs.writeFileSync(it.prompt, `ask ${i + 1}`));
    fs.writeFileSync(items[0].answer, 'by hand');
    await sendPromptFiles(items, { via: 'api', chatFile: path.join(dir, 'chat.json') });
    assert.deepEqual(asked[0].messages.map(m => m.content), ['ask 1', 'by hand', 'ask 2']);
    assert.equal(fs.readFileSync(items[2].answer, 'utf-8'), 're: ask 3');
    const chat = JSON.parse(fs.readFileSync(path.join(dir, 'chat.json'), 'utf-8'));
    assert.equal(chat.via, 'api');
    assert.equal(chat.model, 'big');
    assert.deepEqual(chat.conversations, {});
});

test('an answer cut at the output limit is kept aside, not taken for one', async (t) => {
    await service(t, () => ({ text: '{"names": [', finish: 'length' }));
    const dir = tempWorkDir(t);
    const it = { prompt: path.join(dir, 'prompt.txt'), answer: path.join(dir, 'answer.txt') };
    fs.writeFileSync(it.prompt, 'ask');
    await assert.rejects(sendPromptFiles([it], { via: 'api', chatFile: path.join(dir, 'chat.json') }), /stopped at the output limit/);
    assert.equal(fs.existsSync(it.answer), false);
    assert.equal(fs.readFileSync(path.join(dir, 'cut_answer.txt'), 'utf-8'), '{"names": [');
});

test('the address and key of the large model\'s own endpoint go to no other provider', (t) => {
    const saved = { book: { ...config.book_model }, google: config.google_model.apiKey, local: { ...config.logic_model } };
    t.after(() => { Object.assign(config.book_model, saved.book); config.google_model.apiKey = saved.google; Object.assign(config.logic_model, saved.local); });
    Object.assign(config.book_model, { provider: 'agy', baseUrl: 'https://other.example/v1', apiKey: 'other-key', modelName: 'gemini-x' });
    config.google_model.apiKey = 'google-key';
    Object.assign(config.logic_model, { baseUrl: 'http://local/v1', modelName: 'local-model' });
    // The large model on agy: by API it is Google, with the model kept for it.
    const google = llmManager.getChatSettings();
    assert.equal(google.provider, 'google');
    assert.equal(google.conf.apiKey, 'google-key');
    assert.equal(google.conf.modelName, 'gemini-x');
    assert.equal(google.conf.baseUrl, undefined);
    // Another provider for this chat alone brings its own model.
    const local = llmManager.getChatSettings({ provider: 'local' });
    assert.equal(local.conf.baseUrl, 'http://local/v1');
    assert.equal(local.conf.modelName, 'local-model');
    assert.equal(llmManager.getChatSettings({ provider: 'openai' }).conf.apiKey, 'other-key');
    assert.equal(chatModel({ via: 'api', model: 'gemini-y' }), 'gemini-y');
    assert.throws(() => llmManager.getChatSettings({ provider: 'agy' }), /not an API/);
});

test('--via is checked before anything is sent', () => {
    const opts = (o) => (name) => o[name];
    assert.equal(sendOptions(opts({})).via, 'cli');
    assert.throws(() => sendOptions(opts({ via: 'post' })), /--via takes/);
    assert.throws(() => sendOptions(opts({ provider: 'google' })), /--via api/);
    assert.throws(() => sendOptions(opts({ via: 'api', provider: 'nobody' })), /Invalid provider/);
});

test('each provider has its own chat limit, and the common one without it', async (t) => {
    const asked = await service(t);
    const local = config.logic_model.chatTokens;
    const google = config.google_model.chatTokens;
    t.after(() => { config.logic_model.chatTokens = local; config.google_model.chatTokens = google; });
    config.pipeline.bookCallTokenBudget = 120000;
    config.google_model.chatTokens = 0;
    config.logic_model.chatTokens = 20000;
    const of = (provider) => batchSettings('api', { provider });
    assert.equal(of('google').epochTokens, 120000);
    assert.equal(of('local').epochTokens, 20000);
    // A small window: the seed, a turn and its answer still fit in it.
    const s = of('local');
    assert.ok(s.seedTokens + s.maxSourceTokens * 2.5 < s.epochTokens);
    // The large model's own address keeps its limit to itself, and a limit of
    // its own stands above the threshold meant for a subscription's window.
    config.book_model.chatTokens = 1500000;
    assert.equal(of('openai').epochTokens, 1500000);
    assert.equal(of('local').epochTokens, 20000);
    assert.equal(of('google').epochTokens, 120000);
    // And it is what a request is refused by, before it is sent.
    config.book_model.chatTokens = 50;
    await assert.rejects(apiChat(['word '.repeat(200)]), /over the limit.*chatTokens/);
    assert.equal(asked.length, 0);
});

test('by API a chat is kept under one request, and a turn under one answer', async (t) => {
    await service(t);
    config.pipeline.bookCallTokenBudget = 120000;
    const s = batchSettings('api');
    assert.equal(s.epochTokens, 120000);
    assert.ok(s.seedTokens <= 60000);
    // Reasoning measured by a console while the chat was carried by hand is not sent.
    const session = { ...emptySession(), epoch: 1, epochTokens: 5000, turns: [{ n: 1, epoch: 1, importedAt: 'x' }], chatReport: { epoch: 1, thinkingPerTurn: 40000 } };
    assert.equal(chatEstimate(session, s), 5000);
    assert.equal(chatEstimate(session, batchSettings('cli')), 45000);

    const chunks = Array.from({ length: 12 }, (_, i) => ({ original: `Chunk ${i + 1}.`, tokens: 5000 }));
    const build = (settings) => buildTurn({
        chunks, glossary: [], passport: null, prompts: getPrompts('en'), promptLang: 'en', targetLang: 'Russian', session: emptySession(), settings,
    });
    assert.equal(build(batchSettings('cli')).turn.chunks.length, Number(config.batch.size));
    const { turn, session: next } = build(s);
    assert.ok(turn.chunks.length >= 1 && turn.chunks.length * 5000 <= s.maxSourceTokens);
    // What did not fit is the next turn's, not lost.
    assert.equal(next.cursor, turn.chunks.at(-1));
});

test('a request to Google carries the chat as its own roles', async (t) => {
    const saved = { book: { ...config.book_model }, key: config.google_model.apiKey };
    const sent = [];
    const fake = mock.method(globalThis, 'fetch', async (url, init) => {
        sent.push({ url: String(url), body: JSON.parse(init.body) });
        return new Response(JSON.stringify({
            candidates: [{ content: { role: 'model', parts: [{ text: 'half' }] }, finishReason: 'MAX_TOKENS', index: 0 }],
            usageMetadata: { promptTokenCount: 5000, candidatesTokenCount: 10, thoughtsTokenCount: 40, totalTokenCount: 5050, cachedContentTokenCount: 4100 },
        }), { headers: { 'Content-Type': 'application/json' } });
    });
    t.after(() => { fake.mock.restore(); Object.assign(config.book_model, saved.book); config.google_model.apiKey = saved.key; llmManager.chat = null; });
    Object.assign(config.book_model, { provider: 'google', maxRPM: 0, thinkingLevel: '' });
    config.google_model.apiKey = 'google-key';
    llmManager.chat = null;
    const { turns } = await apiChat(['next'], { model: 'gemini-x', effort: 'high', history: [{ prompt: 'one', answer: 'first' }] });
    assert.match(sent[0].url, /gemini-x/);
    assert.deepEqual(sent[0].body.contents.map(c => [c.role, c.parts[0].text]), [['user', 'one'], ['model', 'first'], ['user', 'next']]);
    assert.equal(sent[0].body.generationConfig.thinkingConfig.thinkingLevel, 'HIGH');
    assert.equal(turns[0].cut, true);
    assert.deepEqual(turns[0].usage, { input_tokens: 900, cache_read_tokens: 4100, output_tokens: 50, thinking_tokens: 40, total_tokens: 5050 });
});
