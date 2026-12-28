/**
 * Whole-book calls sent another way than book_model says, for one run: the
 * way a book's delivery tabs choose it (llmManager.setBookRoute, --book-via).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import config from '../src_v4/config.js';
import { llmManager, bookCallBudget, withBookRoute } from '../src_v4/core/llm_client.js';

function settings(t, book) {
    const saved = { book: { ...config.book_model }, agy: { ...config.agy }, google: { ...config.google_model },
        local: { ...config.logic_model }, budget: config.pipeline.bookCallTokenBudget };
    t.after(() => {
        config.book_model = saved.book; config.agy = saved.agy; config.google_model = saved.google;
        config.logic_model = saved.local; config.pipeline.bookCallTokenBudget = saved.budget;
        llmManager.setBookRoute(null);
    });
    config.book_model = { provider: 'google', modelName: 'gemini-book', ...book };
    config.agy = { ...config.agy, model: 'gemini-4-neon-high', bookTokenBudget: 800000, bookTokenBudgetClaude: 500000 };
    config.google_model = { ...config.google_model, modelName: 'gemma-chunks', chatTokens: 0 };
    config.logic_model = { ...config.logic_model, modelName: 'local-model', chatTokens: 120000 };
    config.pipeline.bookCallTokenBudget = 200000;
}

test('without a route, whole-book calls go as book_model says', (t) => {
    settings(t);
    const { provider, conf } = llmManager.getBookSettings();
    assert.equal(provider, 'google');
    assert.equal(conf.modelName, 'gemini-book');
    assert.equal(bookCallBudget(), 200000);
});

test('through the CLI agent: agy, its model, its window', (t) => {
    settings(t);
    withBookRoute({ via: 'cli' }, () => {
        const { provider, conf } = llmManager.getBookSettings();
        assert.equal(provider, 'agy');
        assert.equal(conf.modelName, 'gemini-4-neon-high');
        assert.equal(bookCallBudget(), 800000);
    });
    withBookRoute({ via: 'cli', model: 'claude-sonnet-5-5' }, () => assert.equal(bookCallBudget(), 500000));
    assert.equal(llmManager.getBookSettings().provider, 'google', 'the route is taken back after');
});

test('through claude: the agent the route or the settings name, its own window', (t) => {
    settings(t);
    withBookRoute({ via: 'cli', agent: 'claude', effort: 'low' }, () => {
        const { provider, conf } = llmManager.getBookSettings();
        assert.equal(provider, 'claude');
        assert.equal(conf.modelName, config.claude.model);
        assert.equal(conf.effort, 'low');
        assert.equal(bookCallBudget(), config.claude.bookTokenBudget);
    });
    config.book_model.provider = 'claude';
    withBookRoute({ via: 'cli' }, () => assert.equal(llmManager.getBookSettings().provider, 'claude'));
    withBookRoute({ via: 'api' }, () => assert.equal(llmManager.getBookSettings().provider, 'google'));
});

test('by API to another provider: its model and its own limit, unless the route names a model', (t) => {
    settings(t);
    withBookRoute({ via: 'api', provider: 'local' }, () => {
        const { provider, conf } = llmManager.getBookSettings();
        assert.equal(provider, 'local');
        assert.equal(conf.modelName, 'local-model');
        assert.equal(bookCallBudget(), 120000);
    });
    withBookRoute({ via: 'api', provider: 'local', model: 'qwen-big' }, () =>
        assert.equal(llmManager.getBookSettings().conf.modelName, 'qwen-big'));
    // A provider with no limit of its own has the common one.
    withBookRoute({ via: 'api', provider: 'google' }, () => assert.equal(bookCallBudget(), 200000));
});

test('by API with the large model on agy, the API is Google', (t) => {
    settings(t, { provider: 'agy' });
    assert.equal(llmManager.getBookSettings().provider, 'agy');
    withBookRoute({ via: 'api' }, () => {
        const { provider, conf } = llmManager.getBookSettings();
        assert.equal(provider, 'google');
        assert.equal(conf.modelName, 'gemini-book', 'the model book_model keeps for the API');
    });
    // The API chosen for when the large model is on agy.
    config.book_model.apiProvider = 'local';
    withBookRoute({ via: 'api' }, () => assert.equal(llmManager.getBookSettings().provider, 'local'));
    assert.equal(llmManager.getChatSettings({}).provider, 'local');
});

test('the translation review takes the original along when asked, and its size is known without counting it anew', async (t) => {
    const { ProjectState } = await import('../src_v4/core/state_manager.js');
    const { buildTranslationReviewPrompt } = await import('../src_v4/stages/05_translation_review.js');
    const { countTokens } = await import('../src_v4/core/tokenizer.js');
    const { tempWorkDir, silenceConsole } = await import('./helpers.js');
    silenceConsole();
    const state = new ProjectState(tempWorkDir(t), 'book');
    state.setChunks(Array.from({ length: 12 }, (_, i) => {
        const original = `The ship number ${i} went out into the dark, and nobody aboard spoke of it again. `.repeat(12);
        const translation = i < 6 ? `Корабль номер ${i} ушёл в темноту, и никто на борту больше об этом не говорил. `.repeat(12) : null;
        return { original, tokens: countTokens(original), translation, ...(translation ? { translationTokens: countTokens(translation) } : {}) };
    }));
    const plain = buildTranslationReviewPrompt(state);
    const both = buildTranslationReviewPrompt(state, { withOriginal: true });
    assert.doesNotMatch(plain.user, /The ship/);
    // Only what is translated goes: the rest has no pair.
    assert.match(both.user, /The ship number 5/);
    assert.doesNotMatch(both.user, /The ship number 6/);
    const real = countTokens(both.user);
    assert.ok(Math.abs(both.tokens.text - real) < real * 0.03, `${both.tokens.text} against ${real}`);
});
