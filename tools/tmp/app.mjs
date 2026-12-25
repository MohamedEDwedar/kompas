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
const T = '/settings/assistant/translation';
const TALL = { translation: [T, 1420], setup: [`${T}?state=setup`, 1620], refused: [`${T}?state=refused`, 1900], names: [`${T}?state=names`, 1500], limit: [`${T}?state=limit`, 1500], offline: [`${T}?state=offline`, 1500], about: ['/settings/about', 915], assistant: ['/settings/assistant', 1200], language: ['/settings/language', 1000], tx: ['/money/transactions/demo-tx-2', 1100], receipt: ['/money/receipts/6', 915], lidl: ['/money/receipts/2', 915], note: ['/money/receipts/1', 915] };
for (const lang of ['en', 'nl', 'ar']) for (const [n, [r, h]] of Object.entries(TALL)) await shot(n, r, lang, { h });
for (const lang of ['en', 'ar']) {
  await shot('sheet-names', '/?sheet=sh-translation-names', lang);
  for (const n of ['translation', 'setup', 'tx', 'receipt', 'about']) await shot(`${n}.200`, TALL[n][0], lang, { w: 206, h: Math.round(TALL[n][1] * 1.3), scale: 2 });
}
await b.close();

// third look
