import { test, expect, type Page } from '@playwright/test';

// Back means the previous screen, not Today and not a fixed parent (owner report, 4 Oct). Each path walks forward
// through the real UI, then goes back (the header button, or the browser's back, which is what the Android hardware
// back does on the web build) and asserts where it lands. A cold deep link has no previous screen: back lands on the
// logical parent.
const path = (page: Page) => new URL(page.url()).pathname;
const at = (page: Page, p: string) => expect.poll(() => path(page)).toBe(p);
// Screens under the top one stay mounted, so several back buttons exist: press the one nothing covers.
const back = async (page: Page) => {
  await expect.poll(() => page.evaluate(() => {
    const hit = [...document.querySelectorAll<HTMLElement>('[data-testid=header-back]')].find((b) => {
      const r = b.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return r.width > 0 && !!top && b.contains(top);
    });
    hit?.click();
    return !!hit;
  })).toBe(true);
};
const start = async (page: Page, to = '/') => { await page.goto(`${to}${to.includes('?') ? '&' : '?'}demo=1&lang=en`); };
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click();
const vis = (page: Page, id: string) => page.locator(`[data-testid=${id}]:visible`).first();
// Albert Heijn's transaction (receipt 2 is linked to it).
const openReceipt = async (page: Page) => { await vis(page, 'tx-row-102').evaluate((e: HTMLElement) => e.click()); await vis(page, 'tx-receipt-link').click(); };
// A side-menu row: the group may be collapsed, so open it by its title first.
async function menu(page: Page, group: string, rowId: string) {
  await page.getByRole('button', { name: 'Menu', exact: true }).first().click();
  const row = page.getByTestId(`drawer-row-${rowId}`);
  if (!(await row.isVisible())) await page.getByText(group, { exact: true }).click();
  await row.click();
}

test('Today > Transactions > a transaction > its receipt: back, back', async ({ page }) => {
  await start(page);
  await tab(page, 'Transactions');
  await at(page, '/transactions');
  await vis(page, 'tx-row-102').evaluate((e: HTMLElement) => e.click());
  await expect.poll(() => path(page)).toMatch(/^\/transactions\/.+/);
  const tx = path(page);
  await vis(page, 'tx-receipt-link').click();
  await at(page, '/receipts/2');
  await back(page); await at(page, tx);
  await back(page); await at(page, '/transactions');
  // A tab root has no header back; the system back from it is covered by the hardware-back tests below.
});

test('Today > Settings > Banks > a bank: back, back, back', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).first().click();
  await at(page, '/settings');
  await page.getByText('Banks', { exact: true }).first().click();
  await at(page, '/settings/banks');
  await page.getByText('ABN AMRO', { exact: true }).first().click();
  await expect.poll(() => path(page)).toMatch(/^\/settings\/banks\/.+/);
  await back(page); await at(page, '/settings/banks');
  await back(page); await at(page, '/settings');
  await back(page); await at(page, '/');
});

test('Plan > Fixed costs > a fixed cost: back, back', async ({ page }) => {
  await start(page);
  await tab(page, 'Plan');
  await at(page, '/plan');
  await page.getByText('Fixed costs', { exact: true }).first().click();
  await at(page, '/plan/fixed');
  await page.getByText('Rent', { exact: true }).first().click();
  await expect.poll(() => path(page)).toMatch(/^\/plan\/fixed\/.+/);
  await back(page); await at(page, '/plan/fixed');
  await back(page); await at(page, '/plan');
});

test('Transactions > Shops > a shop: back, back', async ({ page }) => {
  await start(page);
  await tab(page, 'Transactions');
  await menu(page, 'Shopping', 'stores');
  await at(page, '/stores');
  await vis(page, 'store-row').click();
  await expect.poll(() => path(page)).toMatch(/^\/stores\/.+/);
  await back(page); await at(page, '/stores');
  await back(page); await at(page, '/transactions');
});

test('Inbox > an alert\'s target screen: back lands on the Inbox, then the screen before it', async ({ page }) => {
  await start(page);
  await tab(page, 'Plan');
  await menu(page, 'To do & messages', 'inbox');
  await at(page, '/inbox');
  await page.getByText(/Netflix/).first().click();
  await at(page, '/plan/fixed');
  await back(page); await at(page, '/inbox');
  await back(page); await at(page, '/plan');
});

test('Lists > a list: back, back', async ({ page }) => {
  await start(page, '/transactions');
  await menu(page, 'Shopping', 'lists');
  await at(page, '/lists');
  await page.getByTestId('lists').getByText(/Weekboodschappen|Weekly/i).first().click();
  await expect.poll(() => path(page)).toMatch(/^\/lists\/.+/);
  await back(page); await at(page, '/lists');
  await back(page); await at(page, '/transactions');
});

test('a cold deep link to Banks: back lands on Settings, not Today or a blank screen', async ({ page }) => {
  await start(page, '/settings/banks');
  await expect(page.getByTestId('screen-settings-banks')).toBeVisible();
  await back(page);
  await at(page, '/settings');
  await expect(page.getByTestId('screen-settings')).toBeVisible();
});

test('a cold deep link to a fixed cost: back lands on Fixed costs', async ({ page }) => {
  await start(page, '/plan/fixed/demo-huur');
  await back(page);
  await at(page, '/plan/fixed');
  await expect(page.getByTestId('screen-plan-fixed')).toBeVisible();
});

test('hardware back (the browser back): receipt > transaction > Transactions > Today', async ({ page }) => {
  await start(page);
  await tab(page, 'Transactions');
  await openReceipt(page);
  await at(page, '/receipts/2');
  await page.goBack(); await expect.poll(() => path(page)).toMatch(/^\/transactions\/.+/);
  await page.goBack(); await at(page, '/transactions');
  await page.goBack(); await at(page, '/');
});

test('hardware back (the browser back): Settings > Banks > a bank', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).first().click();
  await page.getByText('Banks', { exact: true }).first().click();
  await page.getByText('ABN AMRO', { exact: true }).first().click();
  await page.goBack(); await at(page, '/settings/banks');
  await page.goBack(); await at(page, '/settings');
  await page.goBack(); await at(page, '/');
});
