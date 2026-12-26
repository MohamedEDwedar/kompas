import { LEGACY, matchLegacy, resolveLegacy, withSearch } from '../legacyRoutes';
import { APP_ROUTES } from '../routes';

const CASES: [string, string][] = [
  ['/transactions', '/money/transactions'],
  ['/transactions/demo-tx-15', '/money/transactions/demo-tx-15'],
  ['/purchases/demo-bol-103', '/money/transactions'],
  ['/receipts/2', '/money/receipts/2'],
  ['/scan/review/7', '/money/receipts/7'],
  ['/insights', '/money'],
  ['/insights/category/boodschappen', '/money/category/boodschappen'],
  ['/insights/leaks', '/money/changed'],
  ['/insights/movers', '/money/changed'],
  ['/insights/compare', '/money/changed'],
  // The three pages What changed replaced (Clarity C5): stored alerts and notifications still name two of them.
  ['/money/leaks', '/money/changed'],
  ['/money/rising', '/money/changed'],
  ['/money/compare', '/money/changed'],
  ['/insights/health', '/plan/savings'],
  ['/insights/groceries', '/shopping/products'],
  ['/insights/groceries/fruit', '/shopping/products/fruit'],
  ['/insights/groceries/fruit/banaan', '/shopping/products/fruit/banaan'],
  ['/plan/confirm', '/plan'],
  ['/plan/contracts', '/plan/fixed'],
  ['/plan/what-if', '/assistant'], // the Assistant offers "What happens if I cancel …" (Clarity C7, P-16)
  // Clarity C6: Savings holds the goals and Health; the yearly costs are a list of Fixed costs. Stored alerts still name the first two.
  ['/plan/goals', '/plan/savings'],
  ['/plan/provisions', '/plan/fixed?filter=yearly'],
  ['/plan/health', '/plan/savings'],
  ['/review', '/'],
  ['/todo', '/agenda?filter=todos'],
  ['/chat', '/assistant'],
  ['/inbox/senders', '/settings/sources/email/senders'],
  ['/stores', '/shopping/shops'],
  ['/stores/albert%20heijn', '/shopping/shops/albert%20heijn'],
  ['/lists', '/shopping'],
  ['/lists/weekboodschappen', '/shopping/lists/weekboodschappen'],
  ['/settings/server', '/settings'],
  ['/settings/telegram', '/settings'],
  ['/settings/banks', '/settings/sources/banks'],
  ['/settings/banks/add', '/settings/sources/banks/add'],
  ['/settings/banks/demo-abnamro', '/settings/sources/banks/demo-abnamro'],
  ['/settings/receipts', '/settings/sources/shops'],
  ['/settings/receipts/login/jumbo', '/settings/sources/shops/login/jumbo'],
  ['/settings/mail', '/settings/sources/email'],
  ['/settings/import', '/settings/sources/import'],
  ['/settings/import/abnamro', '/settings/sources/import/abnamro'],
  ['/settings/ai', '/settings/assistant'],
  ['/settings/sharing', '/settings/household'],
  ['/settings/sharing/invite', '/settings/household/invite'],
  ['/settings/sharing/join', '/settings/household/join'],
  ['/settings/sharing/confirm', '/settings/household/confirm'],
  ['/settings/sharing/split', '/plan/shared'],
];

test.each(CASES)('%s redirects to %s', (from, to) => {
  expect(resolveLegacy(from)).toBe(to);
});

test('the table has exactly the rows above', () => {
  expect(LEGACY).toHaveLength(CASES.length);
});

test('the incoming query merges with the target query and never overwrites it', () => {
  expect(resolveLegacy('/todo?state=empty')).toBe('/agenda?filter=todos&state=empty');
  expect(resolveLegacy('/todo?filter=appointments')).toBe('/agenda?filter=todos');
  expect(resolveLegacy('/stores/albert%20heijn?state=shared&lang=nl')).toBe('/shopping/shops/albert%20heijn?state=shared&lang=nl');
  expect(withSearch('/money', '')).toBe('/money');
});

test('a decoded segment is re-encoded, an encoded one is not encoded twice', () => {
  expect(resolveLegacy('/stores/albert heijn')).toBe('/shopping/shops/albert%20heijn');
  expect(resolveLegacy('/stores/albert%20heijn')).toBe('/shopping/shops/albert%20heijn');
});

test('static rows win over dynamic ones: /settings/banks/add is not a bank id', () => {
  expect(resolveLegacy('/settings/banks/add')).toBe('/settings/sources/banks/add');
});

test('a live route is never redirected (no loops, no shadowing)', () => {
  for (const r of APP_ROUTES) expect(matchLegacy(r.replace(/:[a-z]+/g, 'x1'))).toBeNull();
});

test('every redirect target is a live route', () => {
  const live = APP_ROUTES.map((r) => new RegExp('^' + r.replace(/:[a-z]+/g, '[^/]+') + '$'));
  for (const row of LEGACY) {
    const to = row.to.replace(/:[a-z]+/g, 'x1').split('?')[0];
    expect([to, live.some((re) => re.test(to))]).toEqual([to, true]);
  }
});

test('resolveLegacy keeps a #fragment out of the match and re-appends it', () => {
  expect(resolveLegacy('/todo?state=empty#top')).toBe('/agenda?filter=todos&state=empty#top');
  expect(resolveLegacy('/todo#top')).toBe('/agenda?filter=todos#top');
  expect(resolveLegacy('/money#x')).toBe('/money#x');
});
