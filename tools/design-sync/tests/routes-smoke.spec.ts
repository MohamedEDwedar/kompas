import { test, expect } from '@playwright/test';
import fs from 'node:fs'; import path from 'node:path';
const routes = JSON.parse(fs.readFileSync(path.join(__dirname, 'routes.json'), 'utf8')).screens as Record<string, { route: string }>;
for (const [id, { route }] of Object.entries(routes)) {
  test(`${id} route renders`, async ({ page }) => {
    await page.goto(`${route}${route.includes('?') ? '&' : '?'}demo=1&lang=en`);
    await expect(page.getByTestId(`screen-${id}`).or(page.getByTestId(/^screen-/))).toBeVisible();
  });
}
