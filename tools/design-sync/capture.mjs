// Exported for tools/design-sync/capture-run.mjs, which serves the prototype and supplies the page.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../design/reference').replaceAll(path.sep, '/');

// One source of truth: design/screens.json (tools/design-sync/extract.mjs, from the prototype's own tables) lists every screen, sheet, dialog and dark frame.
const MANIFEST = JSON.parse(fs.readFileSync(path.join(OUT, '../screens.json'), 'utf8'));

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
  const ids = MANIFEST.screens.map(s => s.id);
  const known = await page.evaluate(() => SCREENS.flatMap(g => g[1].map(s => s[0])));
  const missing = ids.filter(i => !known.includes(i));
  if (missing.length) throw new Error(`design/screens.json lists screens the prototype does not have (${missing.join(', ')}); run tools/design-sync/extract.mjs after python prototype/build.py`);
  const phone = page.locator('#phone');
  let n = 0;
  const shoot = async (file) => { const box = await phone.boundingBox(); await page.screenshot({ path: file, animations: 'disabled', clip: { x: Math.round(box.x), y: Math.round(box.y), width: 412, height: 915 } }); n++; };
  for (const lang of ['en', 'nl', 'ar']) {
    await page.evaluate(l => setLang(l), lang);
    for (const id of ids) { await page.evaluate(i => { closeSheet(); go(i, false); }, id); await page.waitForTimeout(70); await shoot(`${OUT}/${lang}/${id}.png`); }
  }
  await page.evaluate(() => { setLang('en'); go('today', false); });
  for (const sh of MANIFEST.sheets.map(x => x.id)) { await page.evaluate(s => openSheet(s), sh); await page.waitForTimeout(260); await shoot(`${OUT}/en/${sh}.png`); }
  for (const d of MANIFEST.dialogs.map(x => x.id)) { await page.evaluate(x => openDialog(x), d); await page.waitForTimeout(70); await shoot(`${OUT}/en/${d}.png`); }
  await page.evaluate(() => { closeSheet(); setAppTheme('dark'); });
  for (const id of MANIFEST.dark.map(f => path.basename(f, '.png'))) { // a sheet opens over Today, as above
    const sheet = id.startsWith('sh-');
    await page.evaluate(([i, s]) => { closeSheet(); go(s ? 'today' : i, false); if (s) openSheet(i); }, [id, sheet]); await page.waitForTimeout(sheet ? 260 : 70); await shoot(`${OUT}/en-dark/${id}.png`);
  }
  await page.evaluate(() => setAppTheme('light'));
  return { screenshots: n, screens: ids.length };
};
