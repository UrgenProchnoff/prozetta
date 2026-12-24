/**
 * prozetta GUI server — the entry point.
 *
 * The routes live in routes/, one file per part of the interface; importing a
 * file registers its routes on the app (see app.js).
 */
import { spawn } from 'child_process';
import { PORT, app } from './app.js';

import './routes/about.js';
import './routes/projects.js';
import './routes/chunks.js';
import './routes/passport.js';
import './routes/glossary.js';
import './routes/run.js';
import './routes/chat.js';
import './routes/agents.js';
import './routes/review.js';
import './routes/book.js';
import './routes/settings.js';

const URL = `http://127.0.0.1:${PORT}`;

/**
 * The browser, opened at the interface — with --open, which start.bat and
 * start.sh pass. Opened once the server listens: the scripts used to open it
 * after a fixed few seconds, and on a slow first start the page came up
 * before the server and said it could not be reached.
 */
function openBrowser() {
    const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', URL]]
        : process.platform === 'darwin' ? ['open', [URL]]
            : ['xdg-open', [URL]];
    const say = () => console.log(`[GUI] Open in your browser / Откройте в браузере: ${URL}`);
    try {
        const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsVerbatimArguments: true });
        child.on('error', say);
        child.unref();
    } catch {
        say();
    }
}

// Express 5 calls this on a failure too, with the error: that is told below.
const server = app.listen(PORT, '127.0.0.1', (error) => {
    if (error) return;
    console.log(`[GUI] prozetta GUI running at ${URL}`);
    if (process.argv.includes('--open')) openBrowser();
});

server.on('error', (e) => {
    if (e.code !== 'EADDRINUSE') throw e;
    // Most likely the program started a second time: what is already there is
    // shown rather than a stack trace.
    console.error(`[GUI] Port ${PORT} is already taken — prozetta may be running already, or another program holds it. ` +
        'To use another port, set GUI_PORT.');
    console.error(`[GUI] Порт ${PORT} уже занят — возможно, prozetta уже запущена, или его держит другая программа. ` +
        'Другой порт задаётся переменной GUI_PORT.');
    if (process.argv.includes('--open')) openBrowser();
    process.exitCode = 1;
});
