import { test } from 'node:test';
import assert from 'node:assert/strict';
import { indexText, entryMatches, entryRegex } from '../src_v4/core/text_stats.js';

// What the whole-text regex finds: the answer the index must give.
const walked = (text, entry) => [...text.matchAll(entryRegex(entry, true))].map(m => m.index);

test('an indexed text finds an entry where walking the whole text does', () => {
    const text = 'Face looked at the face. FACE! Sue Smith met Sue\n   Smith and the Advocate; The Advocate spoke. '
        + 'Neo-szyba, neoszyba, neoszybą. Ekstrapolować ekstrapolowaćx xekstrapolować. Kot, kot, KOT. '
        + 'Sue    \n\n Smith again, and 東京 in Tokyo, 東京タワー.';
    const index = indexText(text);
    const entries = [
        { original: 'Face', type: 'name' }, { original: 'face' }, { original: 'Sue Smith', type: 'name' },
        { original: 'the Advocate', type: 'name' }, { original: 'Advocate', type: 'name' },
        { original: 'neo-szyba' }, { original: 'neoszyba' }, { original: 'ekstrapolować' },
        { original: 'kot' }, { original: 'Kot', type: 'name' }, { original: 'Smith', type: 'name' },
        { original: '東京' }, { original: 'absent' }, { original: 'Sue Smith again' },
    ];
    for (const entry of entries) {
        assert.deepEqual(entryMatches(index, entry), walked(text, entry), entry.original);
    }
});
