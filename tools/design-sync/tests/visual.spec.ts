// Visual regression against the prototype reference screenshots (design/reference/<lang>/<id>.png).
// Run:  npx playwright test -c tools/design-sync/playwright.config.ts
// The app must serve each prototype screen id at a route. Map ids to routes in routes.json.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '../../..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'design/screens.json'), 'utf8'));
const routesJson = JSON.parse(fs.readFileSync(path.join(__dirname, 'routes.json'), 'utf8'));
const routes: Record<string, { route: string; status: 'planned' | 'done' }> = routesJson.screens;
const sheetRoutes: Record<string, { route: string; status: 'planned' | 'done' }> = routesJson.sheets || {};
const LANGS = (process.env.KOMPAS_LANGS || 'en,nl,ar').split(',');
const THRESHOLD = Number(process.env.KOMPAS_DIFF || 0.04); // see tools/design-sync/README.md "Tuning KOMPAS_DIFF" — raised from 0.02 for Task 7 (Today)
const ALL = process.env.KOMPAS_ALL === '1'; // also run planned screens (to see what is missing)

for (const screen of manifest.screens) {
  const entry = routes[screen.id];
  if (!entry || !entry.route) continue;
  if (entry.status !== 'done' && !ALL) { test.skip(`${screen.id} · planned, not implemented yet`, () => {}); continue; }
  const route = entry.route;
  for (const lang of LANGS) {
    test(`${screen.id} · ${lang} matches the prototype`, async ({ page }) => {
      await page.setViewportSize({ width: manifest.size.width, height: manifest.size.height });
      await page.goto(`${route}${route.includes('?') ? '&' : '?'}lang=${lang}&demo=1`);
      await page.waitForLoadState('networkidle');
      await expect(page).toHaveScreenshot([`${lang}`, `${screen.id}.png`], { maxDiffPixelRatio: THRESHOLD, animations: 'disabled' });
    });
  }
}

// Sheets (task-8-brief.md "Visual gate for sheets"): EN only — references were captured with the sheet
// opened over Today in English; the app opens it with no entrance animation via `?sheet=` (app/_layout.tsx).
for (const sheet of manifest.sheets ?? []) {
  const entry = sheetRoutes[sheet.id];
  if (!entry || !entry.route) continue;
  if (entry.status !== 'done' && !ALL) { test.skip(`${sheet.id} · planned, not implemented yet`, () => {}); continue; }
  const route = entry.route;
  test(`${sheet.id} · en matches the prototype`, async ({ page }) => {
    await page.setViewportSize({ width: manifest.size.width, height: manifest.size.height });
    await page.goto(`${route}${route.includes('?') ? '&' : '?'}lang=en&demo=1`);
    await page.waitForLoadState('networkidle');
    await expect(page).toHaveScreenshot(['en', `${sheet.id}.png`], { maxDiffPixelRatio: THRESHOLD, animations: 'disabled' });
  });
}
