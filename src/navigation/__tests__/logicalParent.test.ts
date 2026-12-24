import { logicalParent } from '../goBack';
import { APP_ROUTES } from '../routes';

const live = APP_ROUTES.map((r) => new RegExp('^' + r.replace(/:[a-z]+/g, '[^/]+') + '$'));
const sample = (r: string) => r.replace(/:[a-z]+/g, 'x1');
// Callbacks and the share link are entered from outside; they never show a back button.
const CALLBACKS = ['/bank/callback', '/auth/mail-callback', '/auth/share-callback', '/share-open'];

test('every route has a logical parent that is a live route (null only at Today)', () => {
  for (const r of APP_ROUTES.filter((x) => !CALLBACKS.includes(x))) {
    const parent = logicalParent(sample(r));
    if (r === '/') { expect(parent).toBeNull(); continue; }
    expect(`${r} -> ${parent}`).toMatch(/-> \//);
    expect(live.some((re) => re.test(String(parent)))).toBe(true);
  }
});

test('the parents the owner would expect', () => {
  expect(logicalParent('/money/receipts/2')).toBe('/money');
  expect(logicalParent('/money/transactions/demo-tx-15')).toBe('/money/transactions');
  expect(logicalParent('/money/category/boodschappen')).toBe('/money');
  expect(logicalParent('/money/changed')).toBe('/money');
  expect(logicalParent('/money/receipts')).toBe('/money');
  expect(logicalParent('/money/product/Melk%3Aoverig')).toBe('/money');
  // usePathname gives the name decoded, so one with a slash in it spans two segments.
  expect(logicalParent('/money/product/half/om')).toBe('/money');
  expect(logicalParent('/shopping/lists/weekboodschappen')).toBe('/shopping');
  expect(logicalParent('/shopping/shops/albert%20heijn')).toBe('/shopping/shops');
  expect(logicalParent('/shopping/products/fruit/banaan')).toBe('/shopping/products/fruit');
  expect(logicalParent('/settings/sources')).toBe('/settings');
  expect(logicalParent('/settings/sources/banks/demo-abnamro')).toBe('/settings/sources/banks');
  expect(logicalParent('/settings/sources/shops/login/jumbo')).toBe('/settings/sources/shops');
  expect(logicalParent('/settings/sources/email/senders')).toBe('/settings/sources/email');
  expect(logicalParent('/plan/shared')).toBe('/plan');
  expect(logicalParent('/money')).toBe('/');
  expect(logicalParent('/agenda')).toBe('/');
});
