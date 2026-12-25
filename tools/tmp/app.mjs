import { chromium } from '@playwright/test';
import fs from 'node:fs';
// TEMPORARY: the app's own pages, whole and at twice the text size (half the width at double density), to look at.
fs.mkdirSync('app-pictures', { recursive: true });
const URL = 'http://localhost:8090';
const b = await chromium.launch();
const shot = async (name, route, lang, { w = 412, h = 915, scale = 1, extra = '' } = {}) => {
  const page = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
  page.on('pageerror', (e) => console.log('PAGE ERROR', name, lang, String(e)));
  await page.goto(`${URL}${route}${route.includes('?') ? '&' : '?'}lang=${lang}&demo=1${extra}`);
  await page.waitForLoadState('networkidle');
  await page.locator('[data-testid^="screen-"]:visible').first().waitFor();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `app-pictures/${name}.${lang}.png`, animations: 'disabled' });
  await page.close();
};
const TALL = { agenda: ['/agenda', 1500], past: ['/agenda/past', 915], detail: ['/?sheet=sh-agenda-detail', 915], today: ['/', 1700] };
for (const lang of ['en', 'nl', 'ar']) for (const [n, [r, h]] of Object.entries(TALL)) await shot(n, r, lang, { h });
for (const lang of ['en', 'ar']) await shot('detail.200', TALL.detail[0], lang, { w: 206, h: 900, scale: 2 });
await b.close();

