import { makeTestDb } from '@/data/__tests__/testDb';
import { getSourceRow } from '@/data/repos/receiptSources';
import { AH_HEADERS, getPosReceipt, listPosReceipts } from '../providers/ah/client';
import { normaliseAh } from '../providers/ah/normalise';
import { createAhSource } from '../providers/ah';
import { NotLoggedIn } from '../source';
import { loginFailureOf } from '../storeAuth';

// Phase 7 Task 4 (phone spec §9.3): Albert Heijn over its app API, mirrored from python-appie 0.2.2.
const fx = (n: string) => require(`../../../../tests/fixtures/stores/ah/${n}`);
type Call = { url: string; init: RequestInit };
function fakeFetch(route: (url: string, body: Record<string, unknown>) => { status: number; body: unknown }) {
  const calls: Call[] = [];
  const f = (async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    const r = route(url, init.body ? JSON.parse(String(init.body)) : {});
    return { ok: r.status < 300, status: r.status, json: async () => r.body, text: async () => JSON.stringify(r.body) };
  }) as unknown as typeof fetch;
  return { f, calls };
}
const isList = (b: Record<string, unknown>) => String(b.query ?? '').includes('posReceiptsPage');
const memSecrets = (init: Record<string, string> = {}) => { const m = new Map(Object.entries(init)); return { get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: string) => { m.set(k, v); }, delete: async (k: string) => { m.delete(k); }, m }; };

test('listPosReceipts pages by offset until it passes `since`, with the app headers and the bearer', async () => {
  const { f, calls } = fakeFetch(() => ({ status: 200, body: fx('receipts-list.json') }));
  const out = await listPosReceipts('tok', new Date('2026-08-01'), f, 3);
  expect(out.map((r) => r.id)).toEqual(['ah-fixture-1', 'ah-fixture-2']);
  expect(calls).toHaveLength(1); // the page already reached a receipt before `since`
  expect(calls[0].url).toBe('https://api.ah.nl/graphql');
  expect(calls[0].init.headers).toMatchObject({ ...AH_HEADERS, Authorization: 'Bearer tok' });
  expect(JSON.parse(String(calls[0].init.body)).variables).toEqual({ offset: 0, limit: 3 });
});

test('normaliseAh: items with quantity and unit price; a BONUS line lowers the item above it, never a negative item', () => {
  const r = normaliseAh(fx('receipt-detail.json').data.posReceiptDetails, { externalId: 'ah-fixture-1', purchasedAt: '2026-09-10', totalCents: 1147 });
  expect(r).toMatchObject({ externalId: 'ah-fixture-1', merchant: 'Albert Heijn', store: null, purchased_at: '2026-09-10', total_cents: 1147 });
  expect(r.items.every((i) => i.line_total_cents >= 0)).toBe(true);
  expect(r.items.map((i) => [i.name, i.qty, i.unit_price_cents, i.line_total_cents, i.discount_cents])).toEqual([
    ['AH HALFVOLLE MELK', 2, 119, 238, 0], ['AH VOLKORENBROOD', 1, 189, 189, 0], ["G'OUDEN SCHIJFJES", 1, 499, 499, 125],
    ['AH BANANEN', 1, 149, 149, 0], ['STATIEGELD', 1, 15, 15, 0], ['AH CHIPS NATUREL', 1, 182, 182, 0],
  ]);
  expect(r.items.reduce((a, i) => a + i.line_total_cents - i.discount_cents, 0)).toBe(1147);
});

test('login: the login.ah.nl page in the WebView, the code exchanged at mobile-auth, the refresh token kept', async () => {
  const { db } = makeTestDb();
  const secrets = memSecrets();
  const { f, calls } = fakeFetch(() => ({ status: 200, body: fx('token.json') }));
  const src = createAhSource({ fetch: f, secrets, db: () => db });
  await src.login({ openWebView: async (o) => {
    expect(o.startUrl).toBe('https://login.ah.nl/login?client_id=appie-ios&redirect_uri=appie%3A%2F%2Flogin-exit&response_type=code');
    expect(o.redirectPrefix).toBe('appie://login-exit');
    return 'appie://login-exit?code=XYZ';
  } });
  expect(calls[0].url).toBe('https://api.ah.nl/mobile-auth/v1/auth/token');
  expect(JSON.parse(String(calls[0].init.body))).toEqual({ clientId: 'appie-ios', code: 'XYZ' });
  expect(secrets.m.get('ah.refreshToken')).toBe('fixture-refresh-2');
  expect(await getSourceRow(db, 'ah')).toMatchObject({ status: 'ok' });
});

test('a receipt is fetched with its total from the list; a refused refresh means logged out', async () => {
  const { db } = makeTestDb();
  const secrets = memSecrets({ 'ah.refreshToken': 'r1' });
  const { f, calls } = fakeFetch((url, b) => (url.endsWith('/token/refresh') ? { status: 200, body: fx('token.json') } : { status: 200, body: isList(b) ? fx('receipts-list.json') : fx('receipt-detail.json') }));
  const src = createAhSource({ fetch: f, secrets, db: () => db });
  const list = await src.listReceipts(new Date('2026-08-01'));
  expect(list.map((s) => [s.externalId, s.purchasedAt, s.totalCents])).toEqual([['ah-fixture-1', '2026-09-10', 1147], ['ah-fixture-2', '2026-09-03', 620]]);
  expect(JSON.parse(String(calls[0].init.body))).toEqual({ clientId: 'appie-ios', refreshToken: 'r1' });
  const r = await src.getReceipt('ah-fixture-1');
  expect(r.total_cents).toBe(1147);
  expect(r.purchased_at).toBe('2026-09-10');
  secrets.m.delete('ah.accessToken'); // a restart after the access token expired
  const dead = createAhSource({ fetch: fakeFetch(() => ({ status: 400, body: {} })).f, secrets, db: () => db });
  await expect(dead.listReceipts(new Date('2026-08-01'))).rejects.toBeInstanceOf(NotLoggedIn);
});

test('getReceipt attaches the detail it parsed as raw JSON', async () => {
  const { db } = makeTestDb();
  const { f } = fakeFetch((url, b) => (url.endsWith('/token/refresh') ? { status: 200, body: fx('token.json') } : { status: 200, body: isList(b) ? fx('receipts-list.json') : fx('receipt-detail.json') }));
  const src = createAhSource({ fetch: f, secrets: memSecrets({ 'ah.refreshToken': 'r1' }), db: () => db });
  const r = (await src.getReceipt('ah-fixture-1')) as { raw?: string };
  expect(JSON.parse(r.raw!)).toEqual(fx('receipt-detail.json').data.posReceiptDetails);
});

test('login: the owner refusing (error=access_denied) is a credentials failure, an exchange that AH answers 500 is a changed flow', async () => {
  const { db } = makeTestDb();
  const denied = createAhSource({ fetch: fakeFetch(() => ({ status: 200, body: {} })).f, secrets: memSecrets(), db: () => db });
  const e = await denied.login({ openWebView: async () => 'appie://login-exit?error=access_denied' }).catch((x) => x);
  expect(loginFailureOf(e)).toBe('credentials');
  const broken = createAhSource({ fetch: fakeFetch(() => ({ status: 500, body: {} })).f, secrets: memSecrets(), db: () => db });
  expect(loginFailureOf(await broken.login({ openWebView: async () => 'appie://login-exit?code=XYZ' }).catch((x) => x))).toBe('changed');
});

test('getPosReceipt falls back to the basic query when AH rejects the extra fields', async () => {
  const basic = { posReceiptDetails: { id: 'r1', memberId: 'm', products: [{ id: 1, quantity: 1, name: 'Melk', price: { amount: 1 }, amount: { amount: 1 } }] } };
  const { f, calls } = fakeFetch((_u, b) => ({ status: 200, body: String(b.query).includes('discounts') ? { errors: [{ message: 'Cannot query field "discounts"' }] } : { data: basic } }));
  expect((await getPosReceipt('t', 'r1', f)).products.map((p) => p.name)).toEqual(['Melk']);
  expect(calls).toHaveLength(2);
  expect(String(JSON.parse(String(calls[1].init.body)).query)).not.toContain('discounts');
});

test('getPosReceipt does not retry an HTTP 401', async () => {
  const { f, calls } = fakeFetch(() => ({ status: 401, body: {} }));
  await expect(getPosReceipt('t', 'r1', f)).rejects.toThrow();
  expect(calls).toHaveLength(1);
});
