// Visual regression against the prototype reference screenshots (design/reference/<lang>/<id>.png).
// Run:  npx playwright test -c tools/design-sync/playwright.config.ts
// The app must serve each prototype screen id at a route. Map ids to routes in routes.json.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { createHash } from 'node:crypto';

const root = path.resolve(__dirname, '../../..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'design/screens.json'), 'utf8'));
const routesJson = JSON.parse(fs.readFileSync(path.join(__dirname, 'routes.json'), 'utf8'));
const routes: Record<string, { route: string; status: 'planned' | 'done' }> = routesJson.screens;
const sheetRoutes: Record<string, { route: string; status: 'planned' | 'done' }> = routesJson.sheets || {};
const LANGS = (process.env.KOMPAS_LANGS || 'en,nl,ar').split(',');
// Per-language default (task-9-fix-round-1, controller ruling): 0.04 was only ever needed for Arabic
// font rendering — it let real en/nl content bugs through (a missing chip + section stayed under 4%
// of pixels). en/nl screens that are actually correct measure <= 0.017; sheets are EN-only so they use
// the same 0.02 floor as en/nl. `KOMPAS_DIFF`, when set, overrides every language unconditionally (see
// tools/design-sync/README.md "Tuning KOMPAS_DIFF").
const DEFAULT_THRESHOLD: Record<string, number> = { en: 0.02, nl: 0.02, ar: 0.04 };
const THRESHOLD_OVERRIDE = process.env.KOMPAS_DIFF ? Number(process.env.KOMPAS_DIFF) : undefined;
const thresholdFor = (lang: string) => THRESHOLD_OVERRIDE ?? DEFAULT_THRESHOLD[lang] ?? 0.04;
const ALL = process.env.KOMPAS_ALL === '1'; // also run planned screens (to see what is missing)
// Task 12a (static-export decision): env-gated diagnostic only, never runs by default. Prints the actual
// diff ratio (own pixel-compare, not playwright's internal pixelmatch — same method both runs, so the two
// numbers are comparable to each other even though the exact count won't match toHaveScreenshot's).
const RATIO_LOG = true; // TEMPORARY (C6 Task 12, one run): the ratios of every frame, and the app's pictures of the C6 frames in the report. Taken out in the next commit.
const KEEP = /^(today|plan|insights-category|sh-explain|sh-income|sh-candidate|sh-menu)/;
async function keep(info: import('@playwright/test').TestInfo, lang: string, id: string, png: Buffer) {
  if (!KEEP.test(id)) return;
  await info.attach(`${lang}-${id}`, { body: png, contentType: 'image/png' });
  console.log(`SHOT ${lang} ${id} ${createHash('sha1').update(png).digest('hex')}`);
}
function logRatio(lang: string, id: string, actualPng: Buffer, refPath: string) {
  if (!fs.existsSync(refPath)) return;
  const a = PNG.sync.read(actualPng);
  const b = PNG.sync.read(fs.readFileSync(refPath));
  if (a.width !== b.width || a.height !== b.height) {
    console.log(`RATIO ${lang} ${id} size-mismatch ${a.width}x${a.height} vs ${b.width}x${b.height}`);
    return;
  }
  let diff = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    const d = Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
    if (d > 30) diff++;
  }
  console.log(`RATIO ${lang} ${id} ${(diff / (a.width * a.height)).toFixed(4)}`);
}

// task-11 fix-round-1 controller ruling: the pixel gate alone can't see a missing/extra tab bar (a white
// bar over near-white paper stays under pixelmatch's per-pixel colour threshold — receipt-detail and
// inbox-empty both passed without one). Every prototype screen id is `<section class="screen[
// no-tabs]" id="s-<id>">`; parse that directly rather than hand-maintaining a second list that could
// drift from the prototype.
const protoHtml = fs.readFileSync(path.join(root, 'prototype/kompas.html'), 'utf8');
const NO_TABS = new Set<string>();
for (const m of protoHtml.matchAll(/<section class="([^"]*)" id="s-([a-z0-9-]+)"/g)) {
  if (m[1].includes('no-tabs')) NO_TABS.add(m[2]);
}

// Expo's LogBox toast (expo/log-box/src/toast/ErrorToast.module.css) renders a dark badge over the
// bottom-left tab whenever the dev bundle logs a warning, and the app currently logs ~70 of RN Web's
// `"shadow*" style props are deprecated` on every load. It is dev-server furniture, not the app: the
// references have white there, and it costs ~0.7% of the diff budget on EVERY screen, including ones
// that pass. It lives in a shadow root on a plain body <div>, so it can only be reached by hiding its
// host. Migrating shadow* -> boxShadow removes the warnings at the source and is tracked as stage-exit
// debt; until then this keeps the gate measuring the app rather than the dev server.
async function hideDevOverlay(page: import('@playwright/test').Page) {
  await page.evaluate(() => {
    for (const el of Array.from(document.body.children)) {
      if ((el as Element & { shadowRoot?: ShadowRoot | null }).shadowRoot) (el as HTMLElement).style.display = 'none';
    }
  });
}

// `networkidle` is not "rendered": the app mounts its screen only after in-page async work (sql.js db, demo
// seed, react-query), none of it network. Under CPU contention a capture at networkidle caught a blank page —
// the nl scan-review "flake" (logged 0.0578 in full-suite runs vs 0.0342 alone; reproduced with CDP CPU
// throttling 6x: 0.1714 at networkidle, 0.0341 once rendered). Every route's root view carries a
// `screen-<id>` testID (and a sheet its `sheet-panel`), so wait for that, then for two identical consecutive
// frames — the same settle rule toHaveScreenshot applies — before the diagnostic ratio screenshot.
async function waitForRender(page: import('@playwright/test').Page, sheet = false) {
  await page.locator('[data-testid^="screen-"]:visible').first().waitFor({ state: 'visible' });
  if (sheet) await page.getByTestId('sheet-panel').waitFor({ state: 'visible' });
}
async function settledScreenshot(page: import('@playwright/test').Page) {
  let prev = await page.screenshot({ animations: 'disabled' });
  for (let i = 0; i < 30; i++) {
    await page.waitForTimeout(100);
    const next = await page.screenshot({ animations: 'disabled' });
    if (next.equals(prev)) return next;
    prev = next;
  }
  return prev;
}

for (const screen of manifest.screens) {
  const entry = routes[screen.id];
  if (!entry || !entry.route) continue;
  if (entry.status !== 'done' && !ALL) { test.skip(`${screen.id} · planned, not implemented yet`, () => {}); continue; }
  const route = entry.route;
  for (const lang of LANGS) {
    test(`${screen.id} · ${lang} matches the prototype`, async ({ page }, info) => {
      await page.setViewportSize({ width: manifest.size.width, height: manifest.size.height });
      await page.goto(`${route}${route.includes('?') ? '&' : '?'}lang=${lang}&demo=1`);
      await page.waitForLoadState('networkidle');
      await waitForRender(page);
      await hideDevOverlay(page);
      if (RATIO_LOG) {
        const png = await settledScreenshot(page);
        logRatio(lang, screen.id, png, path.join(root, 'design/reference', lang, `${screen.id}.png`));
        await keep(info, lang, screen.id, png);
      }
      if (entry.status === 'done') {
        // Planned screens render ScreenStub (no tab bar either way), so this only means something once
        // the screen is actually implemented — skip it under KOMPAS_ALL's "what's missing" preview.
        const tabBar = page.getByTestId('tab-bar');
        if (NO_TABS.has(screen.id)) await expect(tabBar).toHaveCount(0);
        else await expect(tabBar).toBeVisible();
      }
      await expect(page).toHaveScreenshot([`${lang}`, `${screen.id}.png`], { maxDiffPixelRatio: thresholdFor(lang), animations: 'disabled' });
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
  test(`${sheet.id} · en matches the prototype`, async ({ page }, info) => {
    await page.setViewportSize({ width: manifest.size.width, height: manifest.size.height });
    await page.goto(`${route}${route.includes('?') ? '&' : '?'}lang=en&demo=1`);
    await page.waitForLoadState('networkidle');
    await waitForRender(page, true);
    await hideDevOverlay(page);
    if (RATIO_LOG) {
      const png = await settledScreenshot(page);
      logRatio('en', sheet.id, png, path.join(root, 'design/reference/en', `${sheet.id}.png`));
      await keep(info, 'en', sheet.id, png);
    }
    await expect(page).toHaveScreenshot(['en', `${sheet.id}.png`], { maxDiffPixelRatio: thresholdFor('en'), animations: 'disabled' });
  });
}
