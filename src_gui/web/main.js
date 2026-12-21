/* prozetta GUI — the entry point. No build step: the browser loads these modules as they are. */

import { esc } from './ui/core.js';
import { route, screens } from './ui/router.js';
import { renderVersion, renderHelp, renderChangelog } from './screens/about.js';
import { renderDashboard } from './screens/dashboard.js';
import { renderGlossary } from './screens/glossary.js';
import { renderMonitor } from './screens/monitor.js';
import { renderBook } from './screens/book.js';
import { renderPassport } from './screens/passport.js';
import { renderHistory } from './screens/history.js';
import { renderChunk } from './screens/chunk.js';
import { renderSettings } from './screens/settings.js';
import { renderSamples } from './screens/samples.js';
import { t, i18n } from './i18n.js';

// ============================================================
// Language switcher
// ============================================================

function initLangSwitcher() {
    const settingsLink = document.getElementById('settings-link');
    if (settingsLink) settingsLink.title = t('nav.settings');

    const sel = document.getElementById('lang-select');
    if (!sel) return;
    sel.title = t('header.lang');
    sel.innerHTML = Object.entries(i18n.langs)
        .map(([code, meta]) => `<option value="${esc(code)}">${esc(meta.name)}</option>`).join('');
    sel.value = i18n.getLang();
    sel.addEventListener('change', () => {
        i18n.setLang(sel.value);
        sel.title = t('header.lang');
        if (settingsLink) settingsLink.title = t('nav.settings');
        renderVersion();   // its tooltip is written in the interface language
        route(); // re-render current view in the new language
    });
}

// --- Go ---
Object.assign(screens, { renderDashboard, renderSettings, renderChangelog, renderHelp, renderGlossary, renderPassport, renderHistory, renderMonitor, renderBook, renderChunk, renderSamples });
initLangSwitcher();
renderVersion();
route();
