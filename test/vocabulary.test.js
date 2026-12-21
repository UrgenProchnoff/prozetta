/**
 * The interface's vocabulary: one word for one thing.
 *
 * Each rule names the word the interface uses and the words it must not use
 * for the same thing. A string that says "чанк" on one screen and "кусок" on
 * the next makes a reader wonder whether they are two things.
 *
 * Rules marked `pending` are decided but not yet applied: the screen that
 * uses the old word is being reworked, and its strings are rewritten with it.
 * They are reported as to-do, not as failures. When a screen is done, drop
 * `pending` from its rules.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import vm from 'vm';

const I18N = new URL('../src_gui/web/i18n.js', import.meta.url);

/** The dictionary as data: the MESSAGES literal, evaluated on its own. */
function messages() {
    const src = fs.readFileSync(I18N, 'utf8');
    const start = src.indexOf('{', src.indexOf('const MESSAGES = '));
    const end = src.indexOf('\n    };', start);
    assert.ok(start > 0 && end > start, 'could not find the MESSAGES literal in i18n.js');
    return vm.runInNewContext(`(${src.slice(start, end + 6)})`);
}

// A word is matched at its start, so every form of it is caught; `(?<!\p{L})`
// is the word boundary that also works for Cyrillic.
const word = (stem, tail = '') => new RegExp(`(?<!\\p{L})${stem}${tail}`, 'iu');

const RULES = [
    { lang: 'ru', use: 'кусок', avoid: [word('чанк')] },
    { lang: 'ru', use: 'ход', avoid: [word('пачк')], pending: 'monitor' },
    { lang: 'ru', use: 'запрос', avoid: [word('вызов')], pending: 'delivery' },
    { lang: 'ru', use: 'находка / правка', avoid: [word('совет', '(?!у|ова)'), word('предложени')], pending: 'findings' },
    { lang: 'ru', use: 'оценка глоссария / оценка перевода', avoid: [word('разбор'), /Спросить ИИ/u], pending: 'findings' },
    { lang: 'ru', use: 'чистка', avoid: [word('прополк')], pending: 'glossary' },
    { lang: 'ru', use: 'основная запись / форма имени', avoid: [word('прайм'), word('клон')], pending: 'glossary' },
];

const dict = messages();

for (const rule of RULES) {
    const name = `${rule.lang}: "${rule.use}", not ${rule.avoid.map(r => r.source.replace(/\(\?<!\\p\{L\}\)/, '')).join(', ')}`;
    const options = rule.pending ? { todo: `waits for the ${rule.pending} rework` } : {};
    test(name, options, () => {
        const offending = Object.entries(dict[rule.lang])
            .filter(([, text]) => rule.avoid.some(re => re.test(text)))
            .map(([key, text]) => `${key}: ${text}`);
        assert.deepEqual(offending, []);
    });
}

test('the dictionary was read: both languages, hundreds of strings', () => {
    assert.ok(Object.keys(dict.ru).length > 500);
    assert.equal(Object.keys(dict.ru).length, Object.keys(dict.en).length);
});
