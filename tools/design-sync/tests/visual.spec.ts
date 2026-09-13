// Visual regression against the prototype reference screenshots (design/reference/<lang>/<id>.png).
// Run:  npx playwright test -c tools/design-sync/playwright.config.ts
// The app must serve each prototype screen id at a route. Map ids to routes in routes.json.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '../../..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'design/screens.json'), 'utf8'));
const routes: Record<string, string> = JSON.parse(fs.readFileSync(path.join(__dirname, 'routes.json'), 'utf8'));
const LANGS = (process.env.KOMPAS_LANGS || 'en,nl,ar').split(',');
const THRESHOLD = Number(process.env.KOMPAS_DIFF || 0.02); // 2 % of pixels may differ (fonts render slightly differently per platform)

for (const screen of manifest.screens) {
  const route = routes[screen.id];
  if (!route) continue; // not implemented yet: no route mapped
  for (const lang of LANGS) {
    test(`${screen.id} · ${lang} matches the prototype`, async ({ page }) => {
      await page.setViewportSize({ width: manifest.size.width, height: manifest.size.height });
      await page.goto(`${route}${route.includes('?') ? '&' : '?'}lang=${lang}&demo=1`);
      await page.waitForLoadState('networkidle');
      await expect(page).toHaveScreenshot([`${lang}`, `${screen.id}.png`], { maxDiffPixelRatio: THRESHOLD, animations: 'disabled' });
    });
  }
}
