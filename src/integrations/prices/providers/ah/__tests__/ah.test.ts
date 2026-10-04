import fs from 'node:fs';
import path from 'node:path';
import { makeTestDb } from '@/data/__tests__/testDb';
import { createTokenKeeper } from '../../../../receipts/storeAuth';
import { PriceNotLoggedIn, PriceRateLimited, PriceSourceUnavailable } from '../../../types';
import { createAhPriceSource } from '../index';
import search from '../../../../../../tests/fixtures/prices/ah/search.json';
import bonus from '../../../../../../tests/fixtures/prices/ah/bonus.json';

const NOW = new Date('2026-10-05T10:00:00Z');
const res = (status: number, body: unknown = {}, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });
function setup(replies: Response[], withToken = true) {
  const m = new Map<string, string>();
  if (withToken) m.set('ah.refreshToken', 'r1');
  const secrets = { get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: string) => { m.set(k, v); }, del: async (k: string) => { m.delete(k); } };
  const calls: { url: string; body: any }[] = [];
  const fetchFn = jest.fn(async (url: any, init?: any) => {
    calls.push({ url: String(url), body: init?.body ? JSON.parse(init.body) : null });
    return replies.shift() ?? res(500);
  });
  const { db } = makeTestDb();
  const keeper = createTokenKeeper({ sourceId: 'ah', persistAccess: true, secrets, db: () => db, refresh: async () => ({ accessToken: 'a2', refreshToken: 'r2', expiresIn: 3600 }) });
  const src = createAhPriceSource({ keeper });
  const run = (text = 'melk') => src.search({ text }, 'ah', { fetch: fetchFn as any, now: NOW });
  return { run, calls, fetchFn };
}

test('search rows map to quotes with size, unit, cents and a derived unit price', async () => {
  const q = await setup([res(200, search)]).run();
  expect(q).toHaveLength(3);
  expect(q[0]).toMatchObject({ store: 'ah', title: 'AH Halfvolle melk', sizeNorm: 1, unit: 'l', priceCents: 119, unitPriceCents: 119, kind: 'app', sourceId: 'ah' });
  expect(q[1]).toMatchObject({ sizeNorm: 0.5, unit: 'kg', priceCents: 149, unitPriceCents: 298 });
  expect(q[2]).toMatchObject({ sizeNorm: 10, unit: 'pc', priceCents: 259 });
  expect(q[0].offer).toBeUndefined();
});

test('Bonus rows map to offers with their validity dates', async () => {
  const q = await setup([res(200, bonus)]).run();
  const v = { validFrom: '2026-10-05', validUntil: '2026-10-11' };
  expect(q.map((x) => x.offer)).toEqual([
    { kind: 'n_plus_m', n: 1, m: 1, text: '1+1 gratis', ...v },
    { kind: 'nth_half', text: '2e halve prijs', ...v },
    { kind: 'x_for_y', x: 2, yCents: 300, text: '2 voor € 3', ...v },
    { kind: 'percent', percent: 25, text: '25% korting', ...v },
    { kind: 'fixed_price', priceCents: 199, text: 'nu € 1,99', ...v },
    { kind: 'unknown', text: 'pak maar mee', ...v },
    { kind: 'fixed_price', priceCents: 150, text: 'pak maar mee', validFrom: null, validUntil: null },
  ]);
});

test('no stored token: PriceNotLoggedIn, no request', async () => {
  const s = setup([], false);
  await expect(s.run()).rejects.toBeInstanceOf(PriceNotLoggedIn);
  expect(s.fetchFn).not.toHaveBeenCalled();
});

test('a 401 refreshes once, then PriceNotLoggedIn', async () => {
  const s = setup([res(401), res(401)]);
  await expect(s.run()).rejects.toBeInstanceOf(PriceNotLoggedIn);
  expect(s.fetchFn).toHaveBeenCalledTimes(2);
});

test('429 carries retry-after; 503 and a network error are unavailable', async () => {
  await expect(setup([res(429, {}, { 'retry-after': '30' })]).run()).rejects.toEqual(new PriceRateLimited(30000));
  await expect(setup([res(503)]).run()).rejects.toBeInstanceOf(PriceSourceUnavailable);
  const s = setup([]);
  s.fetchFn.mockRejectedValueOnce(new TypeError('offline'));
  await expect(s.run()).rejects.toBeInstanceOf(PriceSourceUnavailable);
});

test('the request carries the query words and nothing else', async () => {
  const s = setup([res(200, search)]);
  await s.run('halfvolle melk');
  expect(s.calls[0].body.variables).toEqual({ query: 'halfvolle melk', size: 10 });
});

test('the adapter imports receipt providers but never the receipt registry', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'index.ts'), 'utf8') + fs.readFileSync(path.join(__dirname, '..', 'search.ts'), 'utf8');
  expect(src).toMatch(/receipts\/providers\/ah\//);
  expect(src).not.toMatch(/receipts\/registry/);
});

// AH rotates the refresh token on every refresh: prices and receipts must share one keeper, in either order.
import { createAhKeeper, createAhSource, sharedAhKeeper } from '../../../../receipts/providers/ah';
describe.each([['price then receipt'], ['receipt then price']])('rotating refresh token, %s', (order) => {
  test('one refresh, both succeed, newest refresh token stored', async () => {
    const m = new Map<string, string>([['ah.refreshToken', 'r1']]);
    const secrets = { get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: string) => { m.set(k, v); }, del: async (k: string) => { m.delete(k); } };
    let refreshes = 0;
    const fetchFn = jest.fn(async (url: any, init?: any) => {
      const u = String(url);
      if (u.endsWith('/auth/token/refresh')) {
        if (JSON.parse(init.body).refreshToken !== `r${refreshes + 1}`) return res(401); // a stale token is dead
        refreshes += 1;
        return res(200, { access_token: `a${refreshes}`, refresh_token: `r${refreshes + 1}`, expires_in: 3600 });
      }
      return u.endsWith('/graphql') && String(init.body).includes('SearchProducts') ? res(200, search) : res(200, { data: { posReceiptsPage: { posReceipts: [] } } });
    });
    const { db } = makeTestDb();
    const deps = { fetch: fetchFn as any, secrets, db: () => db };
    const keeper = createAhKeeper(deps);
    const prices = createAhPriceSource({ keeper });
    const receipts = createAhSource(deps, keeper);
    const doPrice = () => prices.search({ text: 'melk' }, 'ah', { fetch: fetchFn as any, now: NOW });
    const doReceipt = () => receipts.listReceipts(new Date('2026-01-01'));
    if (order.startsWith('price')) { await doPrice(); await doReceipt(); } else { await doReceipt(); await doPrice(); }
    expect(refreshes).toBe(1);
    expect(m.get('ah.refreshToken')).toBe('r2');
  });
});

test('the default price adapter uses the process-wide receipt keeper', () => {
  expect(sharedAhKeeper()).toBe(sharedAhKeeper());
  expect(fs.readFileSync(path.join(__dirname, '..', 'index.ts'), 'utf8')).toMatch(/sharedAhKeeper\(\)/);
});
