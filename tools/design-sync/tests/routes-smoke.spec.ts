import { test, expect } from '@playwright/test';
import fs from 'node:fs'; import path from 'node:path';
const routes = JSON.parse(fs.readFileSync(path.join(__dirname, 'routes.json'), 'utf8')).screens as Record<string, { route: string; status: 'planned' | 'done' }>;
for (const [id, { route, status }] of Object.entries(routes)) {
  test(`${id} route renders`, async ({ page }) => {
    await page.goto(`${route}${route.includes('?') ? '&' : '?'}demo=1&lang=en`);
    // 'done' screens must render their own exact testID; 'planned' stub screens (ScreenStub) only
    // guarantee some screen-* testID exists, so keep the fallback for those.
    const locator = status === 'done' ? page.getByTestId(`screen-${id}`) : page.getByTestId(`screen-${id}`).or(page.getByTestId(/^screen-/));
    await expect(locator).toBeVisible();
  });
}
