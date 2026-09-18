// Captures every reference screenshot: serves prototype/ on 8765, runs capture.js against it.
// Usage: node tools/design-sync/capture-run.mjs
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const protoDir = path.resolve(here, '../../prototype');

const server = spawn('python', ['-m', 'http.server', '8765', '--bind', '127.0.0.1'], {
  cwd: protoDir, stdio: 'ignore', shell: process.platform === 'win32',
});

const ready = async () => {
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch('http://127.0.0.1:8765/kompas.html')).ok) return true; } catch {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('prototype server did not come up on 8765');
};

let browser;
try {
  await ready();
  const capture = (await import(pathToFileURL(path.join(here, 'capture.js')).href)).default;
  browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  console.log(await capture(page));
} finally {
  await browser?.close();
  server.kill();
}
