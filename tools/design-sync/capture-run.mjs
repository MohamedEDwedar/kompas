// Captures every reference screenshot: serves prototype/ on 127.0.0.1:8765, runs capture.mjs against it.
// Usage: node tools/design-sync/capture-run.mjs   (or: npm run capture)
import { spawn, spawnSync } from 'node:child_process';
import { chromium } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import capture from './capture.mjs';

// KOMPAS_CAPTURE_PORT: run on another free port when 8765 is taken or reserved for something else.
const PORT = Number(process.env.KOMPAS_CAPTURE_PORT) || 8765;
process.env.KOMPAS_CAPTURE_PORT = String(PORT); // capture.mjs reads the same port
const URL = `http://127.0.0.1:${PORT}/kompas.html`;
const protoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../prototype');

const answers = async () => { try { return (await fetch(URL)).ok; } catch { return false; } };

// Refuse to capture against a server we did not start: it may serve a different tree.
if (await answers()) throw new Error(`something already answers on ${PORT} - stop it first, or the references would come from an unknown server`);

const python = ['python', 'python3'].find(exe => spawnSync(exe, ['--version'], { shell: true }).status === 0);
if (!python) throw new Error('neither python nor python3 is on PATH; the capture needs one to serve prototype/');

const server = spawn(python, ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: protoDir, stdio: 'ignore', shell: true });
let serverGone = null;
server.on('error', e => { serverGone = e; });
server.on('exit', (code, signal) => { serverGone ??= new Error(`the ${python} http.server exited early (code ${code}, signal ${signal})`); });

const stopServer = () => {
  if (server.exitCode !== null || server.signalCode !== null) return;
  // shell:true means server.pid is the shell's; kill the whole tree or http.server survives.
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(server.pid), '/t', '/f'], { stdio: 'ignore' });
  else server.kill();
};

let browser;
try {
  let up = false;
  for (let i = 0; i < 100 && !up; i++) {
    if (serverGone) throw serverGone;
    up = await answers();
    if (!up) await new Promise(r => setTimeout(r, 100));
  }
  if (!up) throw new Error(`prototype server did not answer on ${PORT} within 10s`);

  // KOMPAS_CHROMIUM: a Chromium binary to use when the one Playwright pins is not installed (playwright.config.ts reads it too).
  browser = await chromium.launch({ args: ['--disable-lcd-text'], executablePath: process.env.KOMPAS_CHROMIUM || undefined }); // same text antialiasing as the visual test (playwright.config.ts)
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  console.log(await capture(page));
} finally {
  await browser?.close();
  stopServer();
}
