/* Which screen the address opens, and leaving a screen: its teardown and its unsaved edits. */

import { resetHeader } from './core.js';
import { ask } from './dialog.js';
import { t } from '../i18n.js';

// --- Router ---

let cleanup = null; // page teardown (close SSE etc.)
// Asked before leaving a page with unsaved edits: { dirty(), message }.
// It has to run here, before the page is torn down: the glossary used to ask
// from its teardown, when the address had already changed, so "Cancel" left
// just the same as "OK" and the edits went with it.
let leaveGuard = null;
let asking = false; // the question about leaving is on screen
let currentUrl = location.href;

/** The screens route() opens, filled in by main.js, so that the router imports none of them. */
export const screens = {};

/** What to run when the page is left: its event stream, timers and listeners. */
export function setCleanup(fn) { cleanup = fn; }

export function route() {
    if (leaveGuard?.dirty()) {
        // Put the address back without a second hashchange, the page untouched,
        // and go where the person was going only if they say so. The question
        // is the page's own dialog, which does not stop the script as confirm()
        // did: the answer comes later, and the address is set again then.
        const target = location.href;
        const guard = leaveGuard;
        history.replaceState(null, '', currentUrl);
        // The browser's back button still works under an open dialog: one question at a time.
        if (asking) return;
        asking = true;
        ask({ text: guard.message, confirm: t('dlg.leave'), danger: true }).then(ok => {
            asking = false;
            if (!ok || leaveGuard !== guard) return;
            leaveGuard = null;
            // The same address (a redraw, say in another language) changes no
            // hash and has to be drawn by hand.
            if (target === location.href) route(); else location.href = target;
        });
        return;
    }
    leaveGuard = null;
    currentUrl = location.href;
    if (cleanup) { cleanup(); cleanup = null; }
    const raw = location.hash.replace(/^#/, '') || '/';
    // A finding sends the reader to a chunk and says which quote it meant. The
    // key rides in the URL rather than in a variable so that a reload lands in
    // the same place — the point of arriving at a quote is to work on it, and
    // work involves refreshing the page.
    const [hash, query = ''] = raw.split('?');
    const params = new URLSearchParams(query);
    const parts = hash.split('/').filter(Boolean);
    resetHeader();

    if (parts.length === 0) return screens.renderDashboard();
    if (parts[0] === 'settings') return screens.renderSettings();
    if (parts[0] === 'changelog') return screens.renderChangelog();
    if (parts[0] === 'ui') return screens.renderSamples();
    if (parts[0] === 'help') return screens.renderHelp(parts[1] || '');
    if (parts[0] === 'glossary' && parts[1]) return screens.renderGlossary(decodeURIComponent(parts[1]), params);
    if (parts[0] === 'passport' && parts[1]) return screens.renderPassport(decodeURIComponent(parts[1]), params);
    if (parts[0] === 'history' && parts[1]) return screens.renderHistory(decodeURIComponent(parts[1]), params);
    if (parts[0] === 'monitor' && parts[1]) return screens.renderMonitor(decodeURIComponent(parts[1]));
    if (parts[0] === 'book' && parts[1]) return screens.renderBook(decodeURIComponent(parts[1]));
    if (parts[0] === 'chunk' && parts[1] && parts[2] !== undefined)
        return screens.renderChunk(decodeURIComponent(parts[1]), parseInt(parts[2], 10), params);
    screens.renderDashboard();
}

window.addEventListener('hashchange', route);
// Closing the tab or reloading is leaving too; the browser asks in its own words.
window.addEventListener('beforeunload', (e) => {
    if (leaveGuard?.dirty()) { e.preventDefault(); e.returnValue = ''; }
});

/** Guard the page against leaving with unsaved edits; `isDirty` says whether there are any. */
export function guardLeaving(isDirty, message) {
    leaveGuard = { dirty: isDirty, message };
}
