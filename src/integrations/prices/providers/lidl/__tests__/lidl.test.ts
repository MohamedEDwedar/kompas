import fs from 'node:fs';
import path from 'node:path';
import { makeTestDb } from '@/data/__tests__/testDb';
import { createTokenKeeper } from '../../../../receipts/storeAuth';
import { createLidlKeeper, createLidlSource, sharedLidlKeeper } from '../../../../receipts/providers/lidl';
import { PriceNotLoggedIn, PriceRateLimited, PriceSourceUnavailable } from '../../../types';
import { createLidlPriceSource } from '../index';
import offers from '../../../../../../tests/fixtures/prices/lidl/offers.json';
import coupons from '../../../../../../tests/fixtures/prices/lidl/coupons.json';

const NOW = new Date('2026-10-05T10:00:00Z');
const res = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });
const route = (url: string) => (url.includes('offers') ? offers : coupons);
function setup(replies?: Response[], withToken = true) {
  const m = new Map<string, string>();
  if (withToken) m.set('lidl.refreshToken', 'r1');
  const secrets = { get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: string) => { m.set(k, v); }, del: async (k: string) => { m.delete(k); } };
  const fetchFn = jest.fn(async (url: any) => (replies ? replies.shift() ?? res(500) : res(200, route(String(url)))));
  const { db } = makeTestDb();
  const keeper = createTokenKeeper({ sourceId: 'lidl', persistAccess: true, secrets, db: () => db, refresh: async () => ({ accessToken: 'a2', refreshToken: 'r2', expiresIn: 3600 }) });
  const src = createLidlPriceSource({ keeper, appVersion: async () => null });
  const run = (text = 'melk') => src.search({ text }, 'lidl', { fetch: fetchFn as any, now: NOW });
  return { run, fetchFn };
}

test('an offers row matching the query is one quote with an Offer and validUntil', async () => {
  const q = await setup().run();
  expect(q).toHaveLength(1);
  expect(q[0]).toMatchObject({ store: 'lidl', title: 'Milbona Halfvolle melk 1 l', priceCents: 99, kind: 'app', sourceId: 'lidl',
    offer: { kind: 'percent', percent: 25, text: '25% korting', validFrom: '2026-10-05', validUntil: '2026-10-11' } });
});

test('no token overlap: [] without error', async () => {
  await expect(setup().run('kaas')).resolves.toEqual([]);
});

test('a coupon row maps to an Offer', async () => {
  const q = await setup().run('pindakaas');
  expect(q).toHaveLength(1);
  expect(q[0].offer).toEqual({ kind: 'nth_half', text: '2e halve prijs', validFrom: '2026-10-05', validUntil: '2026-10-18' });
});

test('no token: PriceNotLoggedIn, no request', async () => {
  const s = setup(undefined, false);
  await expect(s.run()).rejects.toBeInstanceOf(PriceNotLoggedIn);
  expect(s.fetchFn).not.toHaveBeenCalled();
});

test('a 401 refreshes once, then PriceNotLoggedIn', async () => {
  const s = setup([res(401), res(401)]);
  await expect(s.run()).rejects.toBeInstanceOf(PriceNotLoggedIn);
  expect(s.fetchFn).toHaveBeenCalledTimes(2);
});

test('429 is rate limited, 503 and a network error are unavailable', async () => {
  await expect(setup([res(429)]).run()).rejects.toBeInstanceOf(PriceRateLimited);
  await expect(setup([res(503)]).run()).rejects.toBeInstanceOf(PriceSourceUnavailable);
  const s = setup();
  s.fetchFn.mockRejectedValueOnce(new TypeError('offline'));
  await expect(s.run()).rejects.toBeInstanceOf(PriceSourceUnavailable);
});

test('one download (offers + coupons) serves many searches in a day; a failure is not cached', async () => {
  const s = setup();
  await s.run('melk'); await s.run('pindakaas');
  expect(s.fetchFn).toHaveBeenCalledTimes(2);
  const f = setup([res(503)]);
  await expect(f.run()).rejects.toBeInstanceOf(PriceSourceUnavailable);
  await expect(f.run()).rejects.toBeInstanceOf(PriceSourceUnavailable);
  expect(f.fetchFn).toHaveBeenCalledTimes(2);
});

test('the default adapter uses the process-wide receipt keeper', () => {
  expect(sharedLidlKeeper()).toBe(sharedLidlKeeper());
  expect(fs.readFileSync(path.join(__dirname, '..', 'index.ts'), 'utf8')).toMatch(/sharedLidlKeeper\(\)/);
});

// Lidl rotates the refresh token on every refresh: prices and receipts must share one keeper, in either order.
describe.each([['price then receipt'], ['receipt then price']])('rotating refresh token, %s', (order) => {
  test('one refresh, both succeed, newest refresh token stored', async () => {
    const m = new Map<string, string>([['lidl.refreshToken', 'r1']]);
    const secrets = { get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: string) => { m.set(k, v); }, del: async (k: string) => { m.delete(k); } };
    let refreshes = 0;
    const fetchFn = jest.fn(async (url: any, init?: any) => {
      const u = String(url);
      if (u.endsWith('/connect/token')) {
        if (!String(init.body).includes(`refresh_token=r${refreshes + 1}`)) return res(401); // a stale token is dead
        refreshes += 1;
        return res(200, { access_token: `a${refreshes}`, refresh_token: `r${refreshes + 1}`, expires_in: 3600 });
      }
      return u.includes('/tickets') ? res(200, { size: 10, totalCount: 0, tickets: [] }) : res(200, route(u));
    });
    const { db } = makeTestDb();
    const deps = { fetch: fetchFn as any, secrets, db: () => db, appVersion: async () => null };
    const keeper = createLidlKeeper(deps);
    const prices = createLidlPriceSource({ keeper, appVersion: async () => null });
    const receipts = createLidlSource(deps, keeper);
    const doPrice = () => prices.search({ text: 'melk' }, 'lidl', { fetch: fetchFn as any, now: NOW });
    const doReceipt = () => receipts.listReceipts(new Date('2026-01-01'));
    if (order.startsWith('price')) { await doPrice(); await doReceipt(); } else { await doReceipt(); await doPrice(); }
    expect(refreshes).toBe(1);
    expect(m.get('lidl.refreshToken')).toBe('r2');
  });
});
