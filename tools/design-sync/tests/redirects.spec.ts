import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// Every old route of src/navigation/legacyTable.json lands on its new address, keeps its query, and does not loop.
const table: { from: string; to: string }[] = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../src/navigation/legacyTable.json'), 'utf8'));
const SAMPLE: Record<string, string> = { id: 'x1', sub: 'fruit', product: 'banaan', key: 'albert%20heijn', source: 'jumbo', bank: 'abnamro' };
// Screens that render nothing for an unknown id get a real demo id, so "the target rendered" is a real check.
const ID_FOR: Record<string, string> = { '/insights/category/:id': 'boodschappen', '/settings/banks/:id': 'demo-abnamro' };
const fill = (p: string, from = p) => p.replace(/:([a-z]+)/g, (_, n) => (n === 'id' && ID_FOR[from]) || SAMPLE[n]);

for (const { from, to } of table) {
  test(`${from} redirects to ${to}`, async ({ page }) => {
    await page.goto(`${fill(from)}${from.includes('?') ? '&' : '?'}demo=1&lang=en`);
    const [wantPath, wantQuery = ''] = fill(to, from).split('?');
    await expect.poll(() => new URL(page.url()).pathname).toBe(wantPath);
    for (const [k, v] of new URLSearchParams(wantQuery)) expect(new URL(page.url()).searchParams.get(k)).toBe(v);
    expect(new URL(page.url()).searchParams.get('demo')).toBe('1');
    await page.waitForTimeout(500);
    expect(new URL(page.url()).pathname).toBe(wantPath);
    await expect(page.locator('[data-testid^="screen-"]:visible').first()).toBeVisible(); // the target rendered, not a blank page
  });
}

test('an old link keeps its query (state, demo, lang) and an encoded id', async ({ page }) => {
  await page.goto('/stores/albert%20heijn?state=shared&demo=1&lang=ar');
  await expect.poll(() => new URL(page.url()).pathname).toBe('/shopping/shops/albert%20heijn');
  const q = new URL(page.url()).searchParams;
  expect(q.get('state')).toBe('shared');
  expect(q.get('demo')).toBe('1');
  expect(q.get('lang')).toBe('ar');
  await expect(page.getByTestId('screen-store-detail-shared')).toBeVisible();
});

// Clarity C6: the four addresses themselves are rows of the table above; this one also has to open the right list.
test('/plan/provisions opens Fixed costs on the yearly and quarterly ones', async ({ page }) => {
  await page.goto('/plan/provisions?demo=1&lang=en');
  await expect(page.getByTestId('screen-plan-fixed-yearly')).toBeVisible();
  await expect(page.getByText('€165 per month set aside', { exact: true })).toBeVisible();
});

test('/purchases/:id lands on Transactions (a removed route)', async ({ page }) => {
  await page.goto('/purchases/7?demo=1&lang=en');
  await expect.poll(() => new URL(page.url()).pathname).toBe('/money/transactions');
});

test('/todo?state=empty opens the empty Agenda', async ({ page }) => {
  await page.goto('/todo?state=empty&demo=1&lang=en');
  await expect.poll(() => new URL(page.url()).pathname).toBe('/agenda');
  await expect(page.getByTestId('screen-agenda-empty')).toBeVisible();
});
