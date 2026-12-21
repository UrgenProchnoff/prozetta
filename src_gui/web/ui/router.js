/* Which screen the address opens, and leaving a screen: its teardown and its unsaved edits. */

// --- Router ---

let cleanup = null; // page teardown (close SSE etc.)
// Asked before leaving a page with unsaved edits; false keeps the person there.
// It has to run here, before the page is torn down: the glossary used to ask
// from its teardown, when the address had already changed, so "Cancel" left
// just the same as "OK" and the edits went with it.
let leaveGuard = null;
let currentUrl = location.href;

/** The screens route() opens, filled in by main.js, so that the router imports none of them. */
export const screens = {};

/** What to run when the page is left: its event stream, timers and listeners. */
export function setCleanup(fn) { cleanup = fn; }

export function route() {
    if (leaveGuard && !leaveGuard()) {
        // Put the address back without a second hashchange; the page is untouched.
        history.replaceState(null, '', currentUrl);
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

    if (parts.length === 0) return screens.renderDashboard();
    if (parts[0] === 'settings') return screens.renderSettings();
    if (parts[0] === 'changelog') return screens.renderChangelog();
    if (parts[0] === 'help') return screens.renderHelp(parts[1] || '');
    if (parts[0] === 'glossary' && parts[1]) return screens.renderGlossary(decodeURIComponent(parts[1]));
    if (parts[0] === 'passport' && parts[1]) return screens.renderPassport(decodeURIComponent(parts[1]));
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
    if (leaveGuard && !leaveGuard.quiet()) { e.preventDefault(); e.returnValue = ''; }
});

/** Guard the page against leaving with unsaved edits; `isDirty` says whether there are any. */
export function guardLeaving(isDirty, message) {
    leaveGuard = Object.assign(() => !isDirty() || confirm(message), { quiet: () => !isDirty() });
}
