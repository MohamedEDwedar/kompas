// Exported for tools/design-sync/capture-run.mjs, which serves the prototype and supplies the page.
module.exports = async (page) => {
  const OUT = 'C:/Work/Kompas/design/reference';
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto('http://127.0.0.1:8765/kompas.html?lang=en&v=' + Date.now() + '#today');
  await page.waitForFunction(() => document.fonts && document.fonts.status === 'loaded' && typeof SCREENS !== 'undefined');
  await page.evaluate(() => setAppTheme('light'));
  const ids = await page.evaluate(() => SCREENS.flatMap(g => g[1].map(s => s[0])));
  const phone = page.locator('#phone');
  let n = 0;
  const shoot = async (file) => { const box = await phone.boundingBox(); await page.screenshot({ path: file, clip: { x: Math.round(box.x), y: Math.round(box.y), width: 412, height: 915 } }); n++; };
  for (const lang of ['en', 'nl', 'ar']) {
    await page.evaluate(l => setLang(l), lang);
    for (const id of ids) { await page.evaluate(i => { closeSheet(); go(i, false); }, id); await page.waitForTimeout(70); await shoot(`${OUT}/${lang}/${id}.png`); }
  }
  await page.evaluate(() => { setLang('en'); go('today', false); });
  for (const sh of ['sh-check','sh-wish','sh-cash','sh-income','sh-candidate','sh-category','sh-explain','sh-decide','sh-accounts','sh-link-receipt','sh-item-edit','sh-provision','sh-goal','sh-liability','sh-purchase','sh-contract','sh-quiet','sh-ai-test','sh-provider']) { await page.evaluate(s => openSheet(s), sh); await page.waitForTimeout(260); await shoot(`${OUT}/en/${sh}.png`); }
  for (const d of ['dlg-inactive','dlg-restore','dlg-disconnect','dlg-delete-receipt','dlg-consent','dlg-mail','dlg-mail-disconnect']) { await page.evaluate(x => openDialog(x), d); await page.waitForTimeout(70); await shoot(`${OUT}/en/${d}.png`); }
  await page.evaluate(() => { closeSheet(); setAppTheme('dark'); });
  for (const id of ['today','plan','insights','transactions','settings']) { await page.evaluate(i => go(i, false), id); await page.waitForTimeout(70); await shoot(`${OUT}/en-dark/${id}.png`); }
  await page.evaluate(() => setAppTheme('light'));
  return { screenshots: n, screens: ids.length };
};
