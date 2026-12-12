import test from 'node:test';
import assert from 'node:assert/strict';
import { toolArgs } from '../src_gui/routes/chat.js';

const run = (model) => toolArgs('batch', 'run', 'Book', { via: 'api', provider: 'local', model });

test('a model is passed under whatever name its server gives it', () => {
    for (const name of ['gemini-3.8-flash', 'moonshotai/kimi-k2', 'Qwen4-35B -GSQ-IQ3_S', './models/Qwen4 (IQ3)-00001-of-00002.gguf', 'Модель 1']) {
        const args = run(name);
        assert.equal(args[args.indexOf('--model') + 1], name);
    }
});

test('a name the tool would read as an option, or not as one line, is refused', () => {
    for (const name of ['--force', '-x', ' lead', 'two\nlines', 'x'.repeat(201)]) {
        assert.throws(() => run(name), /Not a model name/);
    }
});
