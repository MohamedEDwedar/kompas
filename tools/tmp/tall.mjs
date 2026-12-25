import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
fs.mkdirSync('tall', { recursive: true });
const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 1280, height: 2300 } });
page.on('pageerror', (e) => { console.log('PAGE ERROR', String(e)); process.exitCode = 1; });
await page.goto(pathToFileURL(path.resolve('prototype/kompas.html')).href + '?lang=en#today');
await page.evaluate(() => document.fonts.ready);
await page.addStyleTag({ content: '#phone{border:0!important;border-radius:0!important;box-shadow:none!important}#phone .statusbar{display:none!important}' });
const S = { 'settings-translation': 1300, 'settings-translation-setup': 1500, 'settings-about': 915, 'settings-import-bank': 915 };
for (const l of ['en', 'nl', 'ar']) { await page.evaluate((x) => setLang(x), l);
  for (const [s, h] of Object.entries(S)) { await page.evaluate((x) => { closeSheet(); go(x, false); }, s); await page.addStyleTag({ content: `#phone{height:${h}px!important;max-height:none!important}` }); await page.waitForTimeout(120); const x = await page.locator('#phone').boundingBox(); await page.screenshot({ path: `tall/${s}.${l}.png`, clip: { x: Math.round(x.x), y: Math.round(x.y), width: 412, height: h }, animations: 'disabled' }); } }
await b.close();
