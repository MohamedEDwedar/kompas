// Exported for tools/design-sync/capture-run.mjs, which serves the prototype and supplies the page.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../design/reference').replaceAll(path.sep, '/');

export default async (page) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto(`http://127.0.0.1:${process.env.KOMPAS_CAPTURE_PORT || 8765}/kompas.html?lang=en&v=` + Date.now() + '#today');
  await page.waitForFunction(() => typeof SCREENS !== 'undefined');
  await page.evaluate(() => document.fonts.ready);
  if (!await page.evaluate(() => document.fonts.check('16px "Manrope"') && document.fonts.check('600 16px "Fraunces"')))
    throw new Error('Manrope / Fraunces did not load - refusing to capture references in a fallback font');
  await page.evaluate(() => setAppTheme('light'));
  // References show the app only: the prototype's device chrome (1px frame, rounded corners, fake status bar) is not part of it.
  await page.addStyleTag({ content: '#phone{border:0!important;border-radius:0!important;box-shadow:none!important}#phone .statusbar{display:none!important}' });
  const ids = await page.evaluate(() => SCREENS.flatMap(g => g[1].map(s => s[0])));
  const phone = page.locator('#phone');
  let n = 0;
  const shoot = async (file) => { const box = await phone.boundingBox(); await page.screenshot({ path: file, animations: 'disabled', clip: { x: Math.round(box.x), y: Math.round(box.y), width: 412, height: 915 } }); n++; };
  for (const lang of ['en', 'nl', 'ar']) {
    await page.evaluate(l => setLang(l), lang);
    for (const id of ids) { await page.evaluate(i => { closeSheet(); go(i, false); }, id); await page.waitForTimeout(70); await shoot(`${OUT}/${lang}/${id}.png`); }
  }
  await page.evaluate(() => { setLang('en'); go('today', false); });
  for (const sh of ['sh-check','sh-wish','sh-cash','sh-income','sh-candidate','sh-category','sh-category-pick','sh-explain','sh-decide','sh-accounts','sh-link-receipt','sh-item-edit','sh-provision','sh-goal','sh-liability','sh-purchase','sh-purchase-assign','sh-contract','sh-quiet','sh-ai-test','sh-provider','sh-passphrase','sh-budget','sh-nibud','sh-receipt-store','sh-menu','sh-task','sh-store-rename','sh-store-merge','sh-store-split','sh-tx-filter','sh-add-item','sh-pick-product','sh-item-prices','sh-item-prices-differ','sh-plan','sh-list-stores','sh-list-settings','sh-new-list','sh-list-item','sh-share-types','sh-share-carrier','sh-share-import','sh-share-import-error','sh-share-send','sh-share-member','sh-share-create','sh-share-item','sh-share-split','sh-share-settle']) { await page.evaluate(s => openSheet(s), sh); await page.waitForTimeout(260); await shoot(`${OUT}/en/${sh}.png`); }
  for (const d of ['dlg-inactive','dlg-restore','dlg-disconnect','dlg-delete-receipt','dlg-consent','dlg-mail','dlg-mail-disconnect','dlg-chat-confirm','dlg-share-leave','dlg-share-remove','dlg-list-delete']) { await page.evaluate(x => openDialog(x), d); await page.waitForTimeout(70); await shoot(`${OUT}/en/${d}.png`); }
  await page.evaluate(() => { closeSheet(); setAppTheme('dark'); });
  for (const id of ['today','plan','insights','transactions','settings','stores','store-detail']) { await page.evaluate(i => go(i, false), id); await page.waitForTimeout(70); await shoot(`${OUT}/en-dark/${id}.png`); }
  await page.evaluate(() => setAppTheme('light'));
  return { screenshots: n, screens: ids.length };
};
