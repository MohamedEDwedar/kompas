import { makeTestDb } from '@/data/__tests__/testDb';
import { getSourceRow } from '@/data/repos/receiptSources';
import { JUMBO_HEADERS, jumboLogin, listOrders } from '../jumbo/client';
import { normaliseJumbo } from '../jumbo/normalise';
import { createJumboSource } from '../jumbo';
import { receiptSources } from '../registry';
import { NotLoggedIn } from '../source';

// Phase 9 Task 1 (phone spec §9.4): Jumbo online orders over its app API, mirrored from python-jumbo-api 0.9.0 and
// jumbo-wrapper 2.1.0 (both MIT). The fixtures are made up in their documented shapes (docs/stores.md).
const fx = (n: string) => require(`../../../../tests/fixtures/stores/jumbo/${n}`);
type Call = { url: string; init: RequestInit };
function fakeFetch(route: (url: string, init: RequestInit) => { status: number; body: unknown; headers?: Record<string, string> }) {
  const calls: Call[] = [];
  const f = (async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    const r = route(url, init);
    const h = new Map(Object.entries(r.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
    return { ok: r.status < 300, status: r.status, headers: { get: (k: string) => h.get(k.toLowerCase()) ?? null }, json: async () => r.body, text: async () => JSON.stringify(r.body) };
  }) as unknown as typeof fetch;
  return { f, calls };
}
const memSecrets = (init: Record<string, string> = {}) => { const m = new Map(Object.entries(init)); return { get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: string) => { m.set(k, v); }, del: async (k: string) => { m.delete(k); }, m }; };

test('login posts the credentials once and keeps only the token from the x-jumbo-token header', async () => {
  const { f, calls } = fakeFetch(() => ({ status: 200, body: {}, headers: { 'X-Jumbo-Token': 'tok-1' } }));
  expect(await jumboLogin('me@example.com', 'secret', f)).toBe('tok-1');
  expect(calls[0].url).toBe('https://mobileapi.jumbo.com/v17/users/login');
  expect(calls[0].init.method).toBe('POST');
  expect(JSON.parse(String(calls[0].init.body))).toEqual({ username: 'me@example.com', password: 'secret' });
  const bad = fakeFetch(() => ({ status: 401, body: { code: '4014', message: 'Invalid' } }));
  await expect(jumboLogin('me@example.com', 'wrong', bad.f)).rejects.toMatchObject({ failure: 'credentials' });
});

test('listOrders: completed orders since the date, cancelled and open ones skipped, with the app headers', async () => {
  const { f, calls } = fakeFetch(() => ({ status: 200, body: fx('orders-list.json') }));
  const out = await listOrders('tok', new Date('2026-08-01T00:00:00Z'), f);
  expect(out).toEqual([{ externalId: 'jumbo-fixture-1', purchasedAt: '2026-09-08', totalCents: 2390, store: 'online' }]);
  expect(calls[0].url).toBe('https://mobileapi.jumbo.com/v17/users/me/orders?offset=0&count=20');
  expect(calls[0].init.headers).toMatchObject({ ...JUMBO_HEADERS, 'x-jumbo-token': 'tok' });
});

test('normaliseJumbo: each ordered product with quantity, unit price and line total; the paid total', () => {
  const r = normaliseJumbo(fx('order-detail.json').order.data);
  expect(r).toMatchObject({ externalId: 'jumbo-fixture-1', merchant: 'Jumbo', store: 'online', purchased_at: '2026-09-08', total_cents: 2390, currency: 'EUR', confidence: 1 });
  expect(r.items.map((i) => [i.name, i.qty, i.unit_price_cents, i.line_total_cents])).toEqual([
    ['Jumbo Halfvolle Melk 1L', 2, 109, 218], ['Jumbo Volkorenbrood Heel', 1, 239, 239], ['Bananen 5 stuks', 1, 199, 199], ['Jumbo Jong Belegen Kaas Plakken', 1, 549, 549],
    ['Lays Naturel Chips', 2, 139, 278], ['Coca-Cola Zero 1,5L', 1, 189, 189], ['Trostomaten', 1, 159, 159], ['Jumbo Scharreleieren 10 stuks', 1, 299, 299],
  ]);
  expect(r.items.reduce((a, i) => a + i.line_total_cents, 0)).toBe(2130); // the order's itemTotal
});

test('an order without products is refused rather than stored empty', () => {
  expect(() => normaliseJumbo({ ...fx('order-detail.json').order.data, orderProducts: [] })).toThrow('jumbo: no products');
});

test('the source: login keeps the token, sync reads orders, a refused token means log in again', async () => {
  const { db } = makeTestDb();
  const secrets = memSecrets();
  let reject = false;
  const { f } = fakeFetch((url) => {
    if (url.endsWith('/users/login')) return { status: 200, body: {}, headers: { 'x-jumbo-token': 'tok-9' } };
    if (reject) return { status: 401, body: {} };
    return url.includes('/orders/') ? { status: 200, body: fx('order-detail.json') } : { status: 200, body: fx('orders-list.json') };
  });
  const src = createJumboSource({ fetch: f, secrets, db: () => db });
  expect(src).toMatchObject({ id: 'jumbo', displayName: 'Jumbo', auth: 'credentials' });
  expect((await src.health(db)).loggedIn).toBe(false);
  await src.login({ openWebView: async () => '', askCredentials: async () => ({ username: 'me@example.com', password: 'secret' }) });
  expect([...secrets.m.entries()]).toEqual([['jumbo.token', 'tok-9']]); // never the password
  expect((await src.health(db)).loggedIn).toBe(true);
  expect((await src.listReceipts(new Date('2026-08-01'))).map((s) => s.externalId)).toEqual(['jumbo-fixture-1']);
  expect((await src.getReceipt('jumbo-fixture-1')).total_cents).toBe(2390);
  reject = true;
  await expect(src.listReceipts(new Date('2026-08-01'))).rejects.toBeInstanceOf(NotLoggedIn);
  expect((await getSourceRow(db, 'jumbo'))?.status).toBe('not_logged_in');
  await src.logout();
  expect(secrets.m.size).toBe(0);
});

test('login without a credentials form fails clearly', async () => {
  const { db } = makeTestDb();
  const src = createJumboSource({ fetch: fakeFetch(() => ({ status: 200, body: {} })).f, secrets: memSecrets(), db: () => db });
  await expect(src.login({ openWebView: async () => '' })).rejects.toThrow('jumbo: no credentials form');
});

test('Jumbo is in the registry after Albert Heijn', () => {
  expect(receiptSources.map((s) => s.id)).toEqual(['photo', 'lidl', 'ah', 'jumbo', 'mail']);
});

// Deferred item 1: more than 20 orders since the last sync — page until an order is older than `since`.
test('listOrders pages by offset until it passes `since` or runs out, at most 10 pages', async () => {
  const order = (n: number, day: string) => ({ id: `o${n}`, status: 'PICKED_UP', delivery: { date: Date.parse(`${day}T12:00:00+02:00`) }, prices: { total: { amount: 100 + n } } });
  // 45 orders, newest first, one a day from 2026-09-10 back.
  const all = Array.from({ length: 45 }, (_, i) => order(i, new Date(Date.UTC(2026, 8, 10 - i)).toISOString().slice(0, 10)));
  const { f, calls } = fakeFetch((url) => {
    const offset = Number(/offset=(\d+)/.exec(url)![1]);
    return { status: 200, body: { orders: { data: all.slice(offset, offset + 20) } } };
  });
  const out = await listOrders('tok', new Date('2026-08-01T00:00:00Z'), f);
  expect(out).toHaveLength(41); // 10 Sep back to 1 Aug
  expect(calls.map((c) => /offset=(\d+)/.exec(c.url)![1])).toEqual(['0', '20', '40']);
  const recent = fakeFetch((url) => ({ status: 200, body: { orders: { data: all.slice(Number(/offset=(\d+)/.exec(url)![1]), Number(/offset=(\d+)/.exec(url)![1]) + 20) } } }));
  expect(await listOrders('tok', new Date('2026-09-05T00:00:00Z'), recent.f)).toHaveLength(6);
  expect(recent.calls).toHaveLength(1); // the first page already reached an older order
  const endless = fakeFetch(() => ({ status: 200, body: { orders: { data: Array.from({ length: 20 }, (_, i) => order(i, '2026-09-10')) } } }));
  await listOrders('tok', new Date('2020-01-01'), endless.f);
  expect(endless.calls).toHaveLength(10);
});

// Shops repair Task 3: each login failure has its own cause, so the screen can say why.
test.each([
  [401, 'credentials'], [403, 'changed'], [404, 'changed'], [500, 'changed'],
])('a %i login reply is a %s failure', async (status, failure) => {
  const f = (async () => ({ ok: false, status, headers: new Headers(), json: async () => ({}) })) as unknown as typeof fetch;
  await expect(jumboLogin('a@b.nl', 'pw', f)).rejects.toMatchObject({ failure });
});
test('an Akamai 403 is the sign-in changed, not wrong password, and names headers only', async () => {
  const f = (async () => ({ ok: false, status: 403, headers: new Headers({ Server: 'AkamaiGHost' }), text: async () => '<html>Access Denied</html>' })) as unknown as typeof fetch;
  const err = await jumboLogin('a@b.nl', 'pw', f).catch((e) => e);
  expect(err).toMatchObject({ failure: 'changed' });
  expect(String(err.detail ?? err.message)).toContain('HTTP 403 [server]');
  expect(String(err.detail ?? err.message)).not.toContain('AkamaiGHost');
});
test('a 200 without the token header is a changed login', async () => {
  const f = (async () => ({ ok: true, status: 200, headers: new Headers(), json: async () => ({}) })) as unknown as typeof fetch;
  await expect(jumboLogin('a@b.nl', 'pw', f)).rejects.toMatchObject({ failure: 'changed' });
});
test('a network error is a network failure', async () => {
  const f = (async () => { throw new TypeError('Network request failed'); }) as unknown as typeof fetch;
  await expect(jumboLogin('a@b.nl', 'pw', f)).rejects.toMatchObject({ failure: 'network' });
});
