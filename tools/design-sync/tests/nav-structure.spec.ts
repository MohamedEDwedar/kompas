import { test, expect, type Page } from '@playwright/test';

const start = async (page: Page, to = '/') => { await page.goto(`${to}${to.includes('?') ? '&' : '?'}demo=1&lang=en`); };
const path = (page: Page) => new URL(page.url()).pathname;
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click();
// Screens under the top one stay mounted, so count only the Menu buttons nothing covers.
const menuButtons = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-testid=header-menu]')].filter((b) => {
  const r = b.getBoundingClientRect();
  const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return r.width > 0 && !!top && b.contains(top);
}).length);

test('five tabs in order and no Scan tab', async ({ page }) => {
  await start(page);
  await expect(page.getByRole('tab')).toHaveText(['Today', 'Money', 'Plan', 'Agenda', 'Shopping']);
  await expect(page.getByLabel('Scan receipt')).toHaveCount(0);
});

test('exactly one Menu button on each area root, none on a pushed screen', async ({ page }) => {
  for (const p of ['/', '/money', '/plan', '/agenda', '/shopping']) {
    await start(page, p);
    await expect(page.getByTestId('header-menu').first()).toBeVisible();
    expect(await menuButtons(page), p).toBe(1);
  }
  for (const p of ['/money/transactions', '/money/changed', '/money/receipts', '/money/product/Melk', '/plan/fixed', '/plan/due', '/plan/savings', '/shopping/shops', '/settings', '/settings/sources']) {
    await start(page, p);
    await expect(page.getByTestId('header-back').first()).toBeVisible();
    expect(await menuButtons(page), p).toBe(0);
  }
});

test('the side menu lists each unique link once, groups always open', async ({ page }) => {
  await start(page, '/money');
  await page.getByTestId('header-menu').first().click();
  for (const g of ['money', 'plan', 'shopping', 'settings']) await expect(page.getByTestId(`drawer-group-${g}`)).toBeVisible();
  const rows: [string, string][] = [
    ['transactions', 'Transactions'], ['changed', 'What changed'],
    ['income', 'Income'], ['fixed', 'Fixed costs'], ['outstanding', 'Outstanding'], ['budgets', 'Budgets'], ['savings', 'Savings'], ['shared', 'Shared'], ['wishlist', 'Wishes'],
    ['products', 'Products'], ['shops', 'Shops'], ['sources', 'Sources'], ['household', 'Household'],
  ];
  await expect(page.locator('[data-testid^=drawer-row-]')).toHaveCount(rows.length);
  for (const [key, label] of rows) await expect(page.getByTestId(`drawer-row-${key}`)).toContainText(label);
});

for (const [name, p] of [['Today', '/'], ['Money', '/money'], ['Plan', '/plan'], ['Agenda', '/agenda']] as const) {
  test(`the + button is on ${name} and opens the six entries`, async ({ page }) => {
    await start(page);
    if (name !== 'Today') await tab(page, name);
    await expect.poll(() => path(page)).toBe(p);
    await page.getByTestId('plus-fab').click();
    for (const l of ['Scan a receipt', 'Cash payment', 'Appointment', 'Reminder or to-do', 'Fixed cost or income', 'Can I afford it?']) await expect(page.getByTestId('sheet-panel').getByText(l, { exact: true })).toBeVisible();
  });
}

test('the + button is not on Shopping, a pushed screen, Settings or Scan', async ({ page }) => {
  for (const p of ['/shopping', '/money/transactions', '/money/changed', '/money/receipts', '/money/product/Melk', '/plan/fixed', '/plan/due', '/plan/savings', '/settings', '/inbox', '/assistant', '/scan']) {
    await start(page, p);
    await expect(page.locator('[data-testid^="screen-"]:visible').first()).toBeVisible(); // the screen is up, so count 0 is not just "not rendered yet"
    await expect(page.getByTestId('plus-fab')).toHaveCount(0);
  }
});

test('Scan a receipt opens the camera, and back returns to where the + was pressed', async ({ page }) => {
  await start(page);
  await tab(page, 'Plan');
  await page.getByTestId('plus-fab').click();
  await page.getByText('Scan a receipt', { exact: true }).click();
  await expect.poll(() => path(page)).toBe('/scan');
  await page.goBack();
  await expect.poll(() => path(page)).toBe('/plan');
});

test('Fixed cost or income opens a second step over the same screen, no navigation', async ({ page }) => {
  await start(page, '/money');
  await page.getByTestId('plus-fab').click();
  await page.getByText('Fixed cost or income', { exact: true }).click();
  await expect(page.getByText('Add to your plan', { exact: true })).toBeVisible();
  await expect.poll(() => path(page)).toBe('/money');
});

test('Settings, Inbox and Assistant keep the Today tab selected', async ({ page }) => {
  for (const p of ['/settings', '/inbox', '/assistant']) {
    await start(page, p);
    await expect(page.getByRole('tab', { name: 'Today', exact: true }).getByTestId('tab-north')).toBeVisible();
  }
});

test('the + button sits at the end edge: right in English, left in Arabic', async ({ page }) => {
  await page.goto('/?demo=1&lang=en');
  const en = await page.getByTestId('plus-fab').boundingBox();
  await page.goto('/?demo=1&lang=ar');
  const ar = await page.getByTestId('plus-fab').boundingBox();
  const width = page.viewportSize()!.width;
  expect(en!.x + en!.width / 2).toBeGreaterThan(width / 2);
  expect(ar!.x + ar!.width / 2).toBeLessThan(width / 2);
});
