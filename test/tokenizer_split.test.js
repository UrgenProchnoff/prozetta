/** The splitter put in place of the tokenizer library's own expression gives the same parts. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromPreTrained } from '@lenml/tokenizer-gemma3';
import { addedTokenSplitter, countTokens } from '../src_v4/core/tokenizer.js';

const SAMPLES = [
    '', 'Просто строка.', '\n', '\n\n\n', '\t\tотступ\t', 'a\n\nb\n', '\n'.repeat(70) + 'конец',
    '<b>жирный</b> <i>курсив</i>, <unused7>, <нет такого>, a < b', '[multimodal] [нет]', '▁▁▁ x ▁',
    '<start_of_turn>user\nПривет!<end_of_turn>\n', '<<b>>', 'Émile — «œuvre»\n\n\t— Oui.\n',
];

test('the added tokens are split off as the library does', () => {
    const library = fromPreTrained();
    const ours = addedTokenSplitter(library.added_tokens.map(x => x.content));
    for (const text of SAMPLES) {
        assert.deepEqual(text.split(ours), text.split(library.added_tokens_regex).filter(Boolean), JSON.stringify(text.slice(0, 40)));
        assert.equal(countTokens(text), library.encode(text).length, JSON.stringify(text.slice(0, 40)));
    }
});
