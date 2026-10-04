import fs from 'node:fs';
import path from 'node:path';
import { PriceRateLimited, PriceSourceUnavailable } from '../../../types';
import { createAhPriceSource } from '../index';
import bananen from '../../../../../../tests/fixtures/prices/ah/search-bananen.json';
import brood from '../../../../../../tests/fixtures/prices/ah/search-brood-volkoren.json';
import kaas from '../../../../../../tests/fixtures/prices/ah/search-kaas-jong-belegen.json';

// Recorded live on 4 Oct 2026: GET mobile-services/product/search/v2 with an anonymous token.
const NOW = new Date('2026-10-05T10:00:00Z');
const res = (status: number, body: unknown = {}, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });
const TOKEN = { access_token: 'tok1', expires_in: 3600 };
type Call = { url: string; method: string; headers: Record<string, string>; body: any };
// `search` is one reply body or a list of Responses, answered in order; the anonymous token endpoint answers `tokens` in order.
function setup(search: Response[] | unknown, tokens: Response[] = [res(200, TOKEN), res(200, { ...TOKEN, access_token: 'tok2' })]) {
  const replies = Array.isArray(search) && search.every((r) => r instanceof Response) ? (search as Response[]) : [res(200, search)];
  const calls: Call[] = [];
  const fetchFn = jest.fn(async (url: any, init?: any) => {
    const u = String(url);
    calls.push({ url: u, method: init?.method ?? 'GET', headers: init?.headers ?? {}, body: init?.body ? JSON.parse(init.body) : null });
    return u.includes('/token/anonymous') ? tokens.shift() ?? res(500) : replies.shift() ?? res(500);
  });
  const src = createAhPriceSource();
  const run = (text = 'melk', now = NOW) => src.search({ text }, 'ah', { fetch: fetchFn as any, now });
  return { run, calls, fetchFn };
}
const only = <T extends { title: string }>(qs: T[], title: string): T => qs.find((q) => q.title === title)!;
const product = (over: Record<string, unknown>) => ({ products: [{ title: 'AH Test', salesUnitSize: '500 g', currentPrice: null, priceBeforeBonus: 3, isBonus: false, isSponsored: false, isVirtualBundle: false, ...over }] });

test('plain products: price, size and unit price; "Tros" has no size, "per stuk" is one piece', async () => {
  const q = await setup(bananen).run('bananen');
  expect(q.map((x) => x.title)).toEqual(['AH Vers geperste smoothie aardbei banaan', 'AH Bananen tros', 'Danio Romige kwark mango kiwi banaan']);
  expect(only(q, 'AH Bananen tros')).toMatchObject({ store: 'ah', priceCents: 119, sizeNorm: null, unit: null, unitPriceCents: null, kind: 'app', sourceId: 'ah', fetchedAt: NOW.toISOString() });
  const b = await setup(brood).run('brood');
  expect(only(b, 'AH Vloerbrood volkoren heel')).toMatchObject({ priceCents: 269, sizeNorm: 1, unit: 'pc', unitPriceCents: 269 });
});

test('a multi-buy has currentPrice null: the regular price stays and the offer carries the deal', async () => {
  const q = await setup(bananen).run('bananen');
  expect(only(q, 'AH Vers geperste smoothie aardbei banaan')).toMatchObject({ priceCents: 269, sizeNorm: 0.5, unit: 'l', unitPriceCents: 538,
    offer: { kind: 'x_for_y', x: 2, yCents: 349, text: '2 VOOR 3.49', validFrom: '2026-09-28', validUntil: '2026-10-04' } });
  expect(only(q, 'Danio Romige kwark mango kiwi banaan')).toMatchObject({ priceCents: 299, sizeNorm: 0.45, unit: 'kg',
    offer: { kind: 'n_plus_m', n: 1, m: 1, text: '1 + 1 GRATIS' } });
  const [m4] = await setup(product({ bonusMechanism: '4 voor 7.99', isBonus: true, salesUnitSize: '1,5 l', priceBeforeBonus: 2.29, bonusStartDate: '2026-10-05', bonusEndDate: '2026-10-11' })).run();
  expect(m4).toMatchObject({ priceCents: 229, sizeNorm: 1.5, unit: 'l', offer: { kind: 'x_for_y', x: 4, yCents: 799, validFrom: '2026-10-05', validUntil: '2026-10-11' } });
  const k = await setup(kaas).run('kaas');
  expect(only(k, 'AH Zaanlander Jong belegen 48+ plakken')).toMatchObject({ priceCents: 419, sizeNorm: 0.21, unit: 'kg', offer: { kind: 'nth_half', text: '2e Halve Prijs' } });
  expect(only(k, 'AH Goudse jong belegen 48+ plakken').offer).toMatchObject({ kind: 'x_for_y', x: 2, yCents: 550 });
});

test('"VOOR 1.99" is a fixed price on the regular one, also when currentPrice already shows it', async () => {
  const b = await setup(brood).run('brood');
  expect(only(b, 'AH OerDesem volkoren Allinson heel gesneden')).toMatchObject({ priceCents: 269, offer: { kind: 'fixed_price', priceCents: 199, text: 'VOOR 1.99', validUntil: '2026-10-11' } });
  const [c] = await setup(product({ bonusMechanism: 'VOOR 6.99', isBonus: true, salesUnitSize: '12 x 0,33 l', priceBeforeBonus: 9.65 })).run(); // currentPrice null
  expect(c).toMatchObject({ priceCents: 965, sizeNorm: 3.96, unit: 'l', offer: { kind: 'fixed_price', priceCents: 699 } });
});

test('sponsored products and virtual bundles are skipped', async () => {
  expect(await setup(product({ isSponsored: true })).run()).toEqual([]);
  expect(await setup(product({ isVirtualBundle: true })).run()).toEqual([]);
  const q = await setup(bananen).run('bananen'); // recorded: 7 of the 10 results are web-shop bundles
  expect(q.map((x) => x.title)).not.toContain('AH Doosje met aardbei banaan 2-pack');
  expect((await setup(kaas).run('kaas')).map((x) => x.title)).not.toContain('AH Zaanlander Jong belegen 48+ plakken 4-pack');
});

test('an online-only discount is no shop offer: the regular price and no offer', async () => {
  const online = { bonusMechanism: '5% volume voordeel', currentPrice: 2.85, priceBeforeBonus: 3, isBonus: true, promotionType: 'AHONLINE', discountType: 'AHOO', labelType: 'ONLINE' };
  for (const over of [{}, { promotionType: 'NATIONAL', discountType: 'AHOO' }, { promotionType: 'NATIONAL', discountType: 'AH', labelType: 'ONLINE' }]) {
    const [q] = await setup(product({ ...online, ...over })).run();
    expect(q.priceCents).toBe(300);
    expect(q.offer).toBeUndefined();
  }
});

test('an offer with no end (2999-12-31) has validUntil null; an offer text we cannot read is shown, never counted', async () => {
  const [a] = await setup(product({ bonusMechanism: '2e Halve Prijs', isBonus: true, bonusStartDate: '2026-10-05', bonusEndDate: '2999-12-31' })).run();
  expect(a.offer).toMatchObject({ kind: 'nth_half', validFrom: '2026-10-05', validUntil: null });
  const [u] = await setup(product({ bonusMechanism: 'Pak maar mee', currentPrice: 2.5, isBonus: true })).run();
  expect(u).toMatchObject({ priceCents: 250, offer: { kind: 'unknown', text: 'Pak maar mee' } });
  expect(await setup(product({ currentPrice: null, priceBeforeBonus: null })).run()).toEqual([]);
});

test("the anonymous token: one POST, cached until expiry, sent as a bearer; the owner's login is not used", async () => {
  const s = setup([res(200, bananen), res(200, bananen), res(200, bananen)]);
  await s.run('bananen'); await s.run('eieren');
  const tokenCalls = s.calls.filter((c) => c.url.includes('/token/anonymous'));
  expect(tokenCalls).toHaveLength(1);
  expect(tokenCalls[0]).toMatchObject({ method: 'POST', url: 'https://api.ah.nl/mobile-auth/v1/auth/token/anonymous', body: { clientId: 'appie-ios' } });
  expect(s.calls.filter((c) => !c.url.includes('/token/')).every((c) => c.headers.Authorization === 'Bearer tok1')).toBe(true);
  await s.run('bananen', new Date(NOW.getTime() + 3600_000)); // expires_in has passed
  expect(s.calls.filter((c) => c.url.includes('/token/anonymous'))).toHaveLength(2);
  expect(s.calls.at(-1)!.headers.Authorization).toBe('Bearer tok2');
});

test('parallel searches share one token request', async () => {
  const s = setup([res(200, bananen), res(200, bananen), res(200, bananen)]);
  await Promise.all([s.run('a'), s.run('b'), s.run('c')]);
  expect(s.calls.filter((c) => c.url.includes('/token/anonymous'))).toHaveLength(1);
});

test('a 401 gets one fresh token and one retry, then the source is unavailable', async () => {
  const ok = setup([res(401), res(200, bananen)]);
  expect(await ok.run('bananen')).toHaveLength(3);
  expect(ok.calls.filter((c) => c.url.includes('/token/anonymous'))).toHaveLength(2);
  const bad = setup([res(401), res(401), res(200, bananen)]);
  await expect(bad.run()).rejects.toEqual(new PriceSourceUnavailable('HTTP 401'));
  expect(bad.fetchFn).toHaveBeenCalledTimes(4);
});

test('429 carries retry-after; 5xx, a failing token endpoint, a network error and a bad body are unavailable', async () => {
  await expect(setup([res(429, {}, { 'retry-after': '30' })]).run()).rejects.toEqual(new PriceRateLimited(30000));
  await expect(setup([res(503)]).run()).rejects.toBeInstanceOf(PriceSourceUnavailable);
  await expect(setup([res(200, bananen)], [res(500)]).run()).rejects.toBeInstanceOf(PriceSourceUnavailable);
  await expect(setup([res(200, { nope: 1 })]).run()).rejects.toBeInstanceOf(PriceSourceUnavailable);
  const s = setup([]);
  s.fetchFn.mockRejectedValueOnce(new TypeError('offline'));
  await expect(s.run()).rejects.toBeInstanceOf(PriceSourceUnavailable);
});

test('the search is a GET with the query words, relevance order and page size only', async () => {
  const s = setup(bananen);
  await s.run('halfvolle melk');
  const c = s.calls.find((x) => x.url.includes('/product/search/v2'))!;
  const u = new URL(c.url);
  expect(c.method).toBe('GET');
  expect(u.origin + u.pathname).toBe('https://api.ah.nl/mobile-services/product/search/v2');
  expect(Object.fromEntries(u.searchParams)).toEqual({ query: 'halfvolle melk', sortOn: 'RELEVANCE', size: '10', page: '0' });
  expect(c.headers).toMatchObject({ 'x-client-name': 'appie-ios' });
});

test("prices do not use the owner's receipt login (AH rotates that refresh token)", () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'index.ts'), 'utf8') + fs.readFileSync(path.join(__dirname, '..', 'search.ts'), 'utf8');
  expect(src).not.toMatch(/Keeper|withAccess|PriceNotLoggedIn/);
});
