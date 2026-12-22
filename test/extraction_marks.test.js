/** "No terms" is said of a chunk only where terms are collected chunk by chunk. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractsByChunk } from '../src_gui/helpers.js';

test('a glossary made in a chat leaves no chunk marked as missed', () => {
    assert.equal(extractsByChunk({ mode: 'chunks', extracted: 0, glossaryCount: 242 }), false);
    assert.equal(extractsByChunk({ mode: 'chat', extracted: 0, glossaryCount: null }), false);
});

test('extraction not run yet, or stopped halfway, is still shown', () => {
    assert.equal(extractsByChunk({ mode: 'chunks', extracted: 0, glossaryCount: null }), true);
    assert.equal(extractsByChunk({ mode: 'chunks', extracted: 5, glossaryCount: 40 }), true);
});
