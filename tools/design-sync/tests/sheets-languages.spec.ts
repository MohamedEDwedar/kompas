import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// The references hold every sheet in English only (visual.spec.ts). Here the sheets of Clarity C7, whose sentences are the longest of the app, open in Dutch and Arabic:
// nothing may stand outside the sheet or be cut off, and the pictures are in the run's artifact (visual-report) to be looked at.
const sheets: Record<string, { route: string; status: string }> = JSON.parse(fs.readFileSync(path.join(__dirname, 'routes.json'), 'utf8')).sheets;
for (const [id, { route, status }] of Object.entries(sheets)) {
  if (status !== 'done' || !/^sh-(afford|decide)/.test(id)) continue;
  for (const lang of ['nl', 'ar']) {
    test(`${id} · ${lang} stands inside its sheet`, async ({ page }, info) => {
      await page.goto(`${route}${route.includes('?') ? '&' : '?'}lang=${lang}&demo=1`);
      const panel = page.getByTestId('sheet-panel');
      await panel.waitFor({ state: 'visible' });
      await page.waitForLoadState('networkidle');
      await info.attach(`${id}-${lang}`, { body: await page.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
      const outside = await panel.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return [...el.querySelectorAll<HTMLElement>('div[dir], input')].filter((x) => x.childElementCount === 0 || x.tagName === 'INPUT').flatMap((x) => {
          const r = x.getBoundingClientRect();
          return r.width > 0 && (r.left < box.left - 0.5 || r.right > box.right + 0.5 || x.scrollWidth > x.clientWidth + 1) ? [x.textContent || (x as HTMLInputElement).value] : [];
        });
      });
      expect(outside).toEqual([]);
    });
  }
}
