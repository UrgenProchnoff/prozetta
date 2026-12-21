/*
 * #/ui — every shared part of the interface on one page, with made-up content.
 *
 * A service page: nothing links to it. It is where a new part is checked
 * against the rest before a screen uses it, and where a change to the tokens
 * shows everywhere at once. Its own words are not translated: it is for the
 * people building the interface, and none of them is a reader of the book.
 */

import { app, esc, setCrumbs, crumbHome, toast } from '../ui/core.js';
import { ask, askFields } from '../ui/dialog.js';
import { showError } from '../ui/notice.js';
import { phaseCardHtml, wirePhaseCard } from '../ui/phase-card.js';
import { exchangeHtml, wireExchange } from '../ui/exchange.js';

const COLORS = ['--bg', '--panel', '--panel2', '--border', '--rule', '--well', '--text', '--muted', '--accent',
    '--green', '--yellow', '--red', '--violet', '--st-success', '--st-best-effort', '--st-in-progress', '--st-blocked', '--st-pending'];
const SIZES = ['--fs-xs', '--fs-sm', '--fs-md', '--fs-base', '--fs-lg', '--fs-xl'];
const RADII = ['--radius-sm', '--radius', '--radius-lg', '--radius-pill'];

export function renderSamples() {
    setCrumbs(`${crumbHome()} / ${esc('Образцы интерфейса')}`);
    const css = getComputedStyle(document.documentElement);
    const v = name => css.getPropertyValue(name).trim();

    app.innerHTML = `
        <h2>Образцы интерфейса</h2>
        <p class="cfg-hint">Общие части интерфейса на выдуманных данных. Экран нужен тем, кто его строит: ссылок на него нет.</p>

        <h3>Цвета</h3>
        <div class="smp-swatches">${COLORS.map(c => `<div class="smp-swatch"><span style="background:var(${c})"></span><code>${c}</code><small>${esc(v(c))}</small></div>`).join('')}</div>

        <h3>Шрифт и углы</h3>
        <div class="smp-row">${SIZES.map(s => `<span style="font-size:var(${s})">${s.slice(5)} ${esc(v(s))}</span>`).join('')}</div>
        <div class="smp-row">${RADII.map(r => `<span class="smp-radius" style="border-radius:var(${r})">${r.slice(2)}</span>`).join('')}</div>

        <h3>Кнопки и значки</h3>
        <div class="smp-row">
            <button class="primary">Главная</button><button>Обычная</button><button class="danger">Опасная</button>
            <button class="btn-sm">Маленькая</button><button disabled>Недоступна</button><a class="btn" href="#/ui">Ссылка-кнопка</a>
        </div>
        <div class="smp-row">
            <span class="badge">значок</span><span class="badge b-success">переведён</span><span class="badge b-blocked">отказ</span>
            <span class="score-pill">8.5</span>
        </div>

        <h3>Диалог</h3>
        <div class="smp-row">
            <button data-smp="ask">Вопрос</button>
            <button data-smp="danger">Опасное действие</button>
            <button data-smp="fields">Вопрос с полями</button>
        </div>

        <h3>Ошибка в карточке</h3>
        <div class="card">
            <div class="smp-row"><button data-smp="error">Вызвать ошибку</button><button data-smp="toast">Успех: уведомление</button></div>
            <div id="smp-error" hidden></div>
        </div>

        <h3>Карточка фазы</h3>
        <div id="smp-phase"></div>

        <h3>Ручной обмен</h3>
        <div class="card" id="smp-exchange"></div>
    `;

    app.querySelector('[data-smp="ask"]').addEventListener('click', async () =>
        toast('Ответ: ' + (await ask({ text: 'Построить запросы заново? Нынешние запросы и ответы уйдут в папку old-….', confirm: 'Построить заново' }))));
    app.querySelector('[data-smp="danger"]').addEventListener('click', async () =>
        toast('Ответ: ' + (await ask({ title: 'Удалить проект?', text: 'Будут удалены состояние, глоссарий и собранный перевод.\n\nИсходный текст в txt/ останется.', confirm: 'Удалить', danger: true }))));
    app.querySelector('[data-smp="fields"]').addEventListener('click', async () =>
        toast('Ответ: ' + JSON.stringify(await askFields({ text: 'На какой язык перевести?', confirm: 'Создать',
            fields: [{ label: 'Язык перевода', required: true }, { label: 'Суффикс файлов', placeholder: 'de', required: true }] }))));
    app.querySelector('[data-smp="error"]').addEventListener('click', () => showError(document.getElementById('smp-error'), {
        head: 'Ответ не похож на JSON', lines: ['Строка 12, колонка 7.'], pre: '  "advice": Разграничивайте физическую оболочку…', raw: 'Unexpected token Р in JSON at position 312' }));
    app.querySelector('[data-smp="toast"]').addEventListener('click', () => toast('Сохранено', 'ok'));

    const phase = document.getElementById('smp-phase');
    phase.innerHTML = phaseCardHtml({
        title: 'Перевод',
        next: 'переведено 120 из 340, продолжайте.',
        body: `<div class="chat-row"><label>Кусков в ходе <input type="number" value="10" style="width:56px"></label>
            <label><input type="checkbox"> новый чат</label></div>`,
        primary: { label: 'Отправить' },
        stop: { disabled: true },
        menu: [{ action: 'drop', label: 'Отменить ход' }, { action: 'reset', label: 'Сбросить перевод', danger: true }],
    });
    wirePhaseCard(phase, {
        primary: () => { throw new Error('Квота agy исчерпана до 21:40.'); },
        menu: (action) => toast('Меню: ' + action),
    });

    const exchange = document.getElementById('smp-exchange');
    const draw = (answered) => {
        exchange.innerHTML = exchangeHtml({
            hint: 'Вставьте каждый запрос в тот же чат AI Studio и ответ целиком — сюда.',
            prompts: [0, 1, 2].map(k => ({ size: `${(0.4 + k * 0.3).toFixed(2)} МБ`, answered: k < answered })),
            fields: '<label>Чат в консоли, токенов <input type="number" style="width:110px"></label>',
            apply: { label: 'Применить' },
        });
    };
    let answered = 1;
    draw(answered);
    wireExchange(exchange, {
        copy: async (k) => `запрос ${k + 1}`,
        save: async (k, text) => {
            if (!text.trim().startsWith('{')) throw new Error('Ответ не похож на JSON: он должен начинаться с «{».');
            answered = k + 1;
            draw(answered);
        },
        apply: async () => toast('Применено', 'ok'),
    });
}
