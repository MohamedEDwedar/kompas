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
const shot = async (name, h) => { await page.addStyleTag({ content: `#phone{height:${h}px!important;max-height:none!important}` }); await page.waitForTimeout(120); const x = await page.locator('#phone').boundingBox(); await page.screenshot({ path: `tall/${name}.png`, clip: { x: Math.round(x.x), y: Math.round(x.y), width: 412, height: h }, animations: 'disabled' }); };
const S = { 'settings-translation': 1300, 'settings-translation-setup': 1900, 'settings-translation-refused': 1900, 'settings-translation-limit': 915, 'settings-translation-names': 915, 'settings-translation-offline': 915, 'settings-ai': 1200, 'settings-language': 915, 'settings-about': 915, 'tx-detail-commit': 915, 'receipt-detail-mail': 915, 'receipt-detail': 915, agenda: 1100, 'agenda-past': 915, 'agenda-shared': 915 };
for (const l of ['en', 'nl', 'ar']) {
  await page.evaluate((x) => setLang(x), l);
  for (const [s, h] of Object.entries(S)) { await page.evaluate((x) => { closeSheet(); go(x, false); }, s); await shot(`${s}.${l}`, h); }
  for (const s of ['sh-translation-names', 'sh-translation-edit', 'sh-agenda-detail', 'sh-item-edit']) { await page.evaluate((x) => { go('today', false); openSheet(x); }, s); await page.waitForTimeout(250); await shot(`${s}.${l}`, 915); }
  for (const s of ['dlg-translation-nonames', 'dlg-translation-remove']) { await page.evaluate((x) => openDialog(x), s); await shot(`${s}.${l}`, 915); }
  await page.evaluate(() => { openReset('all'); }); await shot(`dlg-reset-all.${l}`, 915);
}
await page.evaluate(() => { setLang('en'); closeSheet(); go('tx-detail-commit', false); document.querySelector('#s-tx-detail-commit [data-component=OriginalToggle]').click(); }); await shot('tx-original.en', 915);
await page.evaluate(() => { go('receipt-detail-mail', false); document.querySelector('#s-receipt-detail-mail [data-component=OriginalToggle]').click(); }); await shot('receipt-mail-original.en', 915);
await page.evaluate(() => { openSheet('sh-agenda-detail'); document.querySelector('#sh-agenda-detail [data-component=OriginalToggle]').click(); }); await page.waitForTimeout(250); await shot('agenda-original.en', 915);
await page.evaluate(() => { closeSheet(); setAppTheme('dark'); document.querySelector('#s-tx-detail-commit [data-component=OriginalToggle]').click(); go('tx-detail-commit', false); }); await shot('tx-dark.en', 915);
await page.evaluate(() => go('settings-translation-refused', false)); await shot('refused-dark.en', 915);
await b.close();
