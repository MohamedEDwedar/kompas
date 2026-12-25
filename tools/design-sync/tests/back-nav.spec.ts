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
// A side-menu row: the groups are always open, so open the drawer with the area header's Menu button and press the row.
async function menu(page: Page, rowId: string) {
  // The Today root stays mounted under the area on top: press the Menu button nothing covers.
  await expect.poll(() => page.evaluate(() => {
    const hit = [...document.querySelectorAll<HTMLElement>('[data-testid=header-menu]')].find((b) => {
      const r = b.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return r.width > 0 && !!top && b.contains(top);
    });
    hit?.click();
    return !!hit;
  })).toBe(true);
  await page.getByTestId(`drawer-row-${rowId}`).click();
}

test('Money > Transactions > a transaction > its receipt: back, back, back', async ({ page }) => {
  await start(page);
  await tab(page, 'Money');
  await at(page, '/money');
  await page.getByText('Transactions', { exact: true }).first().click();
  await at(page, '/money/transactions');
  await vis(page, 'tx-row-102').evaluate((e: HTMLElement) => e.click());
  await expect.poll(() => path(page)).toMatch(/^\/money\/transactions\/.+/);
  const tx = path(page);
  await vis(page, 'tx-receipt-link').click();
  await at(page, '/money/receipts/2');
  await back(page); await at(page, tx);
  await back(page); await at(page, '/money/transactions');
  await back(page); await at(page, '/money');
});

test('Today > profile > Settings > Sources > Bank > a bank: back x4', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).first().click();
  await at(page, '/settings');
  await page.getByText('Sources', { exact: true }).first().click();
  await at(page, '/settings/sources');
  await page.getByText('Bank', { exact: true }).first().click();
  await at(page, '/settings/sources/banks');
  await page.getByText('ABN AMRO', { exact: true }).first().click();
  await expect.poll(() => path(page)).toMatch(/^\/settings\/sources\/banks\/.+/);
  await back(page); await at(page, '/settings/sources/banks');
  await back(page); await at(page, '/settings/sources');
  await back(page); await at(page, '/settings');
  await back(page); await at(page, '/');
});

test('Plan > Fixed costs > a fixed cost: back, back', async ({ page }) => {
  await start(page);
  await tab(page, 'Plan');
  await at(page, '/plan');
  await page.getByText('Fixed costs', { exact: true }).first().click();
  await at(page, '/plan/fixed');
  await page.getByTestId('screen-plan-fixed').getByText('Rent', { exact: true }).click(); // Today, still mounted under it, has a Rent of its own in Coming up
  await expect.poll(() => path(page)).toMatch(/^\/plan\/fixed\/.+/);
  await back(page); await at(page, '/plan/fixed');
  await back(page); await at(page, '/plan');
});

// Plan's pages of Clarity C6: each opens from Plan, and Back returns there.
for (const [row, to, screen] of [['Due', '/plan/due', 'screen-plan-due'], ['Savings', '/plan/savings', 'screen-plan-savings']]) {
  test(`Plan > ${row}: back returns to Plan`, async ({ page }) => {
    await start(page);
    await tab(page, 'Plan');
    await vis(page, 'screen-plan').getByText(row, { exact: true }).first().click();
    await at(page, to);
    await expect(page.getByTestId(screen)).toBeVisible();
    await back(page); await at(page, '/plan');
  });
}

test('Plan > Due > a payment: its fixed cost, back, back', async ({ page }) => {
  await start(page);
  await tab(page, 'Plan');
  await vis(page, 'screen-plan').getByText('Due', { exact: true }).first().click();
  await vis(page, 'screen-plan-due').getByText('Odido', { exact: true }).click();
  await expect.poll(() => path(page)).toMatch(/^\/plan\/fixed\/.+/);
  await back(page); await at(page, '/plan/due');
  await back(page); await at(page, '/plan');
});

test('Today > Coming up > All: the Agenda, back returns to Today', async ({ page }) => {
  await start(page);
  await vis(page, 'screen-today').getByText('All', { exact: true }).first().click();
  await at(page, '/agenda');
  await page.goBack(); await at(page, '/');
});

test('Shopping > Shops > a shop: back, back', async ({ page }) => {
  await start(page);
  await tab(page, 'Shopping');
  await at(page, '/shopping');
  await page.getByText('Shops', { exact: true }).first().click();
  await at(page, '/shopping/shops');
  await vis(page, 'store-row').click();
  await expect.poll(() => path(page)).toMatch(/^\/shopping\/shops\/.+/);
  await back(page); await at(page, '/shopping/shops');
  await back(page); await at(page, '/shopping');
});

test('Money > the side menu > Shops: lands on /shopping/shops, back returns to Money', async ({ page }) => {
  await start(page);
  await tab(page, 'Money');
  await at(page, '/money');
  await menu(page, 'shops');
  await at(page, '/shopping/shops');
  await back(page); await at(page, '/money');
});

test('Shopping > a list: back, back', async ({ page }) => {
  await start(page);
  await tab(page, 'Shopping');
  await page.getByTestId('screen-shopping').getByText(/Weekboodschappen|Weekly/i).first().click();
  await expect.poll(() => path(page)).toMatch(/^\/shopping\/lists\/.+/);
  await back(page); await at(page, '/shopping');
});

test('Plan > Inbox (header bell) > an alert\'s screen: back lands on the Inbox, then on Plan', async ({ page }) => {
  await start(page);
  await tab(page, 'Plan');
  await page.getByRole('button', { name: /^Inbox/ }).first().click();
  await at(page, '/inbox');
  await page.getByText(/Netflix/).first().click();
  await at(page, '/plan/fixed');
  await back(page); await at(page, '/inbox');
  await back(page); await at(page, '/plan');
});

test('Money > Assistant (header icon) > back returns to Money', async ({ page }) => {
  await start(page);
  await tab(page, 'Money');
  await page.getByRole('button', { name: 'Assistant', exact: true }).first().click();
  await at(page, '/assistant');
  await back(page); await at(page, '/money');
});

test('a cold deep link to Banks: back lands on Sources', async ({ page }) => {
  await start(page, '/settings/sources/banks');
  await expect(page.getByTestId('screen-settings-banks')).toBeVisible();
  await back(page); await at(page, '/settings/sources');
  await expect(page.getByTestId('screen-settings-sources')).toBeVisible();
});

test('a cold deep link to a fixed cost: back lands on Fixed costs', async ({ page }) => {
  await start(page, '/plan/fixed/demo-huur');
  await back(page); await at(page, '/plan/fixed');
});

// Money's own pages (Clarity C5): each opens from Money, and Back returns there.
const fromMoney = async (page: Page) => { await start(page); await tab(page, 'Money'); await at(page, '/money'); };
const onMoney = (page: Page, text: string) => vis(page, 'screen-money').getByText(text, { exact: true }).first();

for (const [row, to, screen] of [['What changed', '/money/changed', 'screen-money-changed'], ['Receipts', '/money/receipts', 'screen-money-receipts']]) {
  test(`Money > ${row}: back returns to Money`, async ({ page }) => {
    await fromMoney(page);
    await onMoney(page, row).click();
    await at(page, to);
    await expect(page.getByTestId(screen)).toBeVisible();
    await back(page); await at(page, '/money');
  });
}

test('Money > By product > a product: its prices, back returns to Money', async ({ page }) => {
  await fromMoney(page);
  await onMoney(page, 'By product').click();
  await onMoney(page, 'Milk').click();
  await at(page, '/money/product/Melk');
  await expect(page.getByTestId('screen-money-product')).toContainText('Price per shop');
  await back(page); await at(page, '/money');
});

test('Money > What changed > a product that rose: back, back', async ({ page }) => {
  await fromMoney(page);
  await onMoney(page, 'What changed').click();
  await vis(page, 'screen-money-changed').getByText('T-shirt', { exact: true }).click();
  await at(page, '/money/product/T-shirt');
  await back(page); await at(page, '/money/changed');
  await back(page); await at(page, '/money');
});

// The demo has no such product, so the address is the one the app writes for the name (src/navigation/productHref.ts);
// the page of an unknown product is titled with its key.
test('a cold link to a product whose name holds / % + and a space: the page gets the name exactly, back lands on Money', async ({ page }) => {
  const name = 'Zq%41 a/b 50% + x';
  await start(page, `/money/product/${encodeURIComponent(name.replaceAll('%', '%25'))}`);
  await expect(page.getByTestId('screen-money-product'), `the product page titled "${name}"`).toContainText(name);
  await back(page); await at(page, '/money');
});

test('a cold OLD link (the Insights leaks): it redirects, and back lands on Money', async ({ page }) => {
  await start(page, '/insights/leaks');
  await at(page, '/money/changed');
  await back(page); await at(page, '/money');
});

test('hardware back (browser back): receipt > transaction > Transactions > Money > Today', async ({ page }) => {
  await start(page);
  await tab(page, 'Money');
  await page.getByText('Transactions', { exact: true }).first().click();
  await openReceipt(page);
  await at(page, '/money/receipts/2');
  await page.goBack(); await expect.poll(() => path(page)).toMatch(/^\/money\/transactions\/.+/);
  await page.goBack(); await at(page, '/money/transactions');
  await page.goBack(); await at(page, '/money');
  await page.goBack(); await at(page, '/');
});

test('hardware back (browser back): Settings > Sources > Banks > a bank', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).first().click();
  await page.getByText('Sources', { exact: true }).first().click();
  await page.getByText('Bank', { exact: true }).first().click();
  await page.getByText('ABN AMRO', { exact: true }).first().click();
  await page.goBack(); await at(page, '/settings/sources/banks');
  await page.goBack(); await at(page, '/settings/sources');
  await page.goBack(); await at(page, '/settings');
  await page.goBack(); await at(page, '/');
});

// Clarity C7: a sheet has no address of its own. Close leaves the page under it as it was; the browser's back leaves that page, and the sheet goes with it.
// (Android's back key closes the sheet only: tools/emulator-smoke.)
const sheet = (page: Page) => page.getByTestId('sheet-panel');
test('Today > Can I afford it? > Close: Today stays', async ({ page }) => {
  await start(page);
  await page.getByText('Can I afford it?', { exact: true }).first().click();
  await expect(sheet(page).getByText('Yes, you can.')).toBeVisible();
  await sheet(page).getByText('Close', { exact: true }).click();
  await expect(sheet(page)).toHaveCount(0);
  await at(page, '/');
});

test('Plan > Wishes > a wish > browser back: Plan, without the sheet', async ({ page }) => {
  await start(page);
  await tab(page, 'Plan');
  await page.getByText('Wishes', { exact: true }).first().click();
  await at(page, '/plan/wishlist');
  await vis(page, 'screen-plan-wishlist').getByText('Sneakers', { exact: true }).click();
  await expect(sheet(page).getByText('Let it go')).toBeVisible();
  await page.goBack();
  await at(page, '/plan');
  await expect(sheet(page)).toHaveCount(0);
});
