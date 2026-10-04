import { getSourceRow } from '@/data/repos/receiptSources';
import fs from 'node:fs';
import path from 'node:path';
import { makeTestDb } from '@/data/__tests__/testDb';
import { createTokenKeeper } from '../../../../receipts/storeAuth';
import { sharedLidlKeeper } from '../../../../receipts/providers/lidl';
import { PriceNotLoggedIn, PriceRateLimited, PriceSourceUnavailable } from '../../../types';
import { createLidlPriceSource } from '../index';
import bananen from '../../../../../../tests/fixtures/prices/lidl/site-search-bananen.json';
import brood from '../../../../../../tests/fixtures/prices/lidl/site-search-brood-volkoren.json';
import eieren from '../../../../../../tests/fixtures/prices/lidl/site-search-eieren.json';
import coupons from '../../../../../../tests/fixtures/prices/lidl/promotionslist.json';

// Recorded live on 4 Oct 2026: the public lidl.nl search (prices) and the Lidl Plus promotionslist v2 (coupons).
const NOW = new Date('2026-10-05T10:00:00Z');
const res = (status: number, body: unknown = {}, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });
type Call = { url: string; headers: Record<string, string> };
// `search` is one body for every search, or a list of Responses; `coupon` answers the promotionslist.
function setup(o: { search?: unknown; searches?: Response[]; coupon?: Response[] | unknown; token?: boolean } = {}) {
  const m = new Map<string, string>();
  if (o.token !== false) m.set('lidl.refreshToken', 'r1');
  const secrets = { get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: string) => { m.set(k, v); }, delete: async (k: string) => { m.delete(k); } };
  const calls: Call[] = [];
  const couponReplies = Array.isArray(o.coupon) && o.coupon.every((r) => r instanceof Response) ? (o.coupon as Response[]) : null;
  const fetchFn = jest.fn(async (url: any, init?: any) => {
    const u = String(url);
    calls.push({ url: u, headers: init?.headers ?? {} });
    if (u.includes('/promotionslist')) return couponReplies ? couponReplies.shift() ?? res(500) : res(200, o.coupon ?? coupons);
    return o.searches ? o.searches.shift() ?? res(500) : res(200, o.search ?? bananen);
  });
  const { db } = makeTestDb();
  const keeper = createTokenKeeper({ sourceId: 'lidl', persistAccess: true, secrets, db: () => db, refresh: async () => ({ accessToken: 'a2', refreshToken: 'r2', expiresIn: 3600 }) });
  const src = createLidlPriceSource({ keeper, appVersion: async () => null });
  const run = (text: string, now = NOW) => src.search({ text }, 'lidl', { fetch: fetchFn as any, now });
  const searchCalls = () => calls.filter((c) => c.url.includes('/q/api/search'));
  const couponCalls = () => calls.filter((c) => c.url.includes('/promotionslist'));
  return { run, calls, fetchFn, searchCalls, couponCalls };
}
// A site-search reply with in-store items: [title, price, discountText?].
const item = (title: string, price: number, discountText?: string, badge = 'Alleen in de winkel vanaf 05/10 - 11/10') => ({
  gridbox: { data: { fullTitle: title, keyfacts: { title }, category: 'Food', price: { price, oldPrice: 0, packaging: {}, ...(discountText ? { discount: { discountText } } : {}) }, lidlPlus: [], stockAvailability: { badgeInfo: { badges: [{ text: badge }] } } } },
});
const site = (...items: ReturnType<typeof item>[]) => ({ q: 'x', numFound: items.length, items });
const only = <T extends { title: string }>(qs: T[], title: string): T => qs.find((q) => q.title === title)!;
// The offer a one-item shelf gives for `title` (each title is its own query).
const offerOf = async (title: string, price = 1.99, o: Parameters<typeof setup>[0] = {}) => (await setup({ ...o, search: site(item(title, price)) }).run(title))[0].offer;
const WEEK = { validFrom: '2026-10-05', validUntil: '2026-10-11' };

test('in-store food items become quotes: price, size and the week of the deal; the regular price stays', async () => {
  const q = await setup({ search: brood }).run('brood volkoren'); // "Tijgervolkoren heel vloerbrood": compound words match
  expect(q).toHaveLength(1);
  expect(q[0]).toMatchObject({ store: 'lidl', title: 'Tijgervolkoren heel vloerbrood', priceCents: 111, kind: 'app', sourceId: 'lidl', fetchedAt: NOW.toISOString(),
    offer: { kind: 'fixed_price', priceCents: 95, text: 'Actie', ...WEEK } });
  const e = await setup({ search: eieren }).run('eierkoeken');
  expect(e[0]).toMatchObject({ title: 'Eierkoeken', priceCents: 146, sizeNorm: 12, unit: 'pc', unitPriceCents: 12,
    offer: { kind: 'fixed_price', priceCents: 109, text: '-25%', ...WEEK } });
});

test('no regular price on the site (oldPrice 0): the price stays as shown; "Elders" and pack texts are no offer', async () => {
  const q = await setup({ search: eieren }).run('kaasplakken');
  expect(only(q, 'LEERDAMMER Kaasplakken')).toMatchObject({ priceCents: 199, sizeNorm: 0.16, unit: 'kg' });
  expect(only(q, 'LEERDAMMER Kaasplakken').offer).toBeUndefined();
  expect(only(q, 'Goudse kaasplakken extra oud')).toMatchObject({ priceCents: 699, sizeNorm: 0.5, unit: 'kg' }); // "Halve kilo"
  const a = await setup({ search: eieren }).run('actimel');
  expect(a[0]).toMatchObject({ priceCents: 399, sizeNorm: 1.2, unit: 'l' }); // "12x100 ml"
  expect(a[0].offer).toBeUndefined(); // "12-pack"
});

test('a volume deal text is shown but never counted', async () => {
  const w = await setup({ search: bananen }).run('walnoten');
  expect(w[0]).toMatchObject({ priceCents: 399, sizeNorm: 0.5, unit: 'kg', offer: { kind: 'unknown', text: '30% volumevoordeel', ...WEEK } });
  const body = site(item('Kattendroogvoer', 6.49, '44% volumevoordeel'));
  (body.items[0].gridbox.data.price as any).packaging = { text: '5 kilo' };
  expect((await setup({ search: body }).run('kattendroogvoer'))[0]).toMatchObject({ priceCents: 649, sizeNorm: 5, unit: 'kg', offer: { kind: 'unknown', text: '44% volumevoordeel' } });
});

test('"tot -23%" (prices vary) keeps the lowest shown price and the text', async () => {
  const body = site(item('Kipfilet', 1.99, 'tot -23%'));
  Object.assign(body.items[0].gridbox.data.price, { oldPrice: 2.59, packaging: { text: '150 g' } });
  const [cheap] = await setup({ search: body }).run('kipfilet');
  expect(cheap).toMatchObject({ priceCents: 199, sizeNorm: 0.15, unit: 'kg', offer: { kind: 'unknown', text: 'tot -23%' } });
});

test('a Lidl Plus member price block: the Plus price rides in the offer, marked "Lidl Plus"', async () => {
  const b = await setup({ search: bananen }).run('bananen');
  expect(b).toHaveLength(1);
  expect(b[0]).toMatchObject({ title: 'Rainforest Alliance bananen', priceCents: 115, sizeNorm: 1, unit: 'kg',
    offer: { kind: 'fixed_price', priceCents: 89, text: '-23% met Lidl Plus', validFrom: '2026-10-09', validUntil: '2026-10-11' } });
});

test('a Plus block with no old price: the Plus price itself, offer text "Lidl Plus"', async () => {
  const body = site(item('Spinazie', 1));
  (body.items[0].gridbox.data as any).price = {};
  (body.items[0].gridbox.data as any).lidlPlus = [{ price: { price: 0.79, packaging: { text: '300 g' } } }];
  const [q] = await setup({ search: body }).run('spinazie');
  expect(q).toMatchObject({ priceCents: 79, sizeNorm: 0.3, unit: 'kg', offer: { kind: 'unknown', text: 'Lidl Plus' } });
});

test('only items whose title words match every query word; online-shop items are skipped', async () => {
  expect(await setup({ search: bananen }).run('bananen blender')).toEqual([]); // every query word must match
  expect(await setup({ search: bananen }).run('halfvolle melk')).toEqual([]); // noise the site returns for any query
  expect(await setup({ search: bananen }).run('blender')).toEqual([]); // recorded "Ook in de winkel" and "Leverbaar": the online shop, not a food deal
  expect((await setup({ search: brood }).run('brood')).map((x) => x.title)).toEqual(['Tijgervolkoren heel vloerbrood', 'Akira bao broodjes']); // end or start of a word, not the middle of "Chocoladebroodje"
  const b = await setup({ search: site(item('Appelflap', 1), item('Appel', 2, undefined, 'Leverbaar'), item('Ananas', 1)) }).run('appel');
  expect(b.map((x) => x.title)).toEqual(['Appelflap']); // a word of 4+ letters also matches the start or end of a compound
});

test('"Alleen in de winkel" without dates, or a week without "vanaf", still resolves; dates take the year nearest today', async () => {
  const a = await setup({ search: site(item('Appel', 1, '-20%', 'Alleen in de winkel'), item('Peer', 1, '-20%', 'Alleen in de winkel 30/09 - 07/10')) }).run('appel');
  expect(a[0].offer).toMatchObject({ validFrom: null, validUntil: null });
  const p = await setup({ search: site(item('Peer', 1, '-20%', 'Alleen in de winkel 30/09 - 07/10')) }).run('peer');
  expect(p[0].offer).toMatchObject({ validFrom: '2026-09-30', validUntil: '2026-10-07' });
  const y = await setup({ search: site(item('Peer', 1, '-20%', 'Alleen in de winkel vanaf 28/12 - 03/01')) }).run('peer', new Date('2026-12-27T10:00:00Z'));
  expect(y[0].offer).toMatchObject({ validFrom: '2026-12-28', validUntil: '2027-01-03' });
});

// Coupons (Lidl Plus, logged in): sections AllStores/OtherStores, no prices, matched to a quote by title words.
test('a coupon matches a quote by title words and becomes its percent offer, asking the owner to activate it', async () => {
  const q = await setup({ search: site(item('Roomyoghurt', 1.29)) }).run('roomyoghurt');
  expect(q[0].offer).toEqual({ kind: 'percent', percent: 25, text: '25% KORTING', coupon: { source: 'lidl-plus', activated: false }, validFrom: '2026-09-28', validUntil: '2026-10-04' });
  const act = JSON.parse(JSON.stringify(coupons));
  act.sections[0].promotions.find((p: any) => p.title === 'Roomyoghurt').isActivated = true;
  const a = await setup({ search: site(item('Roomyoghurt', 1.29)), coupon: act }).run('roomyoghurt');
  expect(a[0].offer).toMatchObject({ kind: 'percent', percent: 25, text: '25% KORTING', coupon: { source: 'lidl-plus', activated: true } });
});

test('coupon words must all be in the quote title; a "NU" price coupon is a fixed price; amounts off and unknown texts are not used', async () => {
  expect(await offerOf('Zoete trostomaten 500 g')).toMatchObject({ kind: 'percent', percent: 20 });
  expect(await offerOf('Verse rookworst', 2.69)).toMatchObject({ kind: 'fixed_price', priceCents: 169, coupon: { activated: true } }); // a Standard deal needs no activation
  expect(await offerOf('Zoete tomaten')).toBeUndefined(); // 'trostomaten' is not in the title
  expect(await offerOf('Tomaten')).toBeUndefined(); // a plainer title than the coupon's
  expect(await offerOf('Gouda plakken jong', 3.79)).toBeUndefined(); // "€1 KORTING"
  expect(await offerOf('Kippeling', 4.99)).toBeUndefined(); // "€1 KORTING"
});

test('K8: a coupon needs whole words: "Roomyoghurt" does not attach to "Chocoladeroomyoghurt" or "Roomyoghurtbeker"', async () => {
  expect(await offerOf('Chocoladeroomyoghurt', 1.29)).toBeUndefined();
  expect(await offerOf('Roomyoghurtbeker', 1.29)).toBeUndefined();
});

test('online-shop coupons, minimum-spend coupons and short happy hours are not used', async () => {
  expect(await offerOf('Esmara dames gewatteerde jas', 30)).toBeUndefined(); // OnlineShop
  expect(await offerOf('Wasmiddel klein en krachtig vol', 5)).toBeUndefined(); // GRATIS, minimum spend
  expect(await offerOf('Op alle broodjes van de warme bakker', 1)).toBeUndefined(); // 50% for 4 hours
  expect(await offerOf('Griekse yoghurt', 2.69)).toMatchObject({ kind: 'percent', percent: 25 }); // OtherStores is used
});

test('a quote that already has an offer keeps it (its price is already the deal)', async () => {
  const [q] = await setup({ search: site({ ...item('Roomyoghurt', 1.29, '-10%') }) }).run('roomyoghurt');
  expect(q.offer?.text).toBe('-10%');
});

test('coupon request: v2 promotionslist with the app headers and Country NL; the site search sends no login', async () => {
  const s = setup({ search: site(item('Roomyoghurt', 1.29)) });
  await s.run('roomyoghurt');
  expect(s.couponCalls()).toHaveLength(1);
  expect(s.couponCalls()[0].url).toBe('https://coupons.lidlplus.com/app/api/v2/promotionslist');
  expect(s.couponCalls()[0].headers).toMatchObject({ Authorization: 'Bearer a2', Country: 'NL', App: 'com.lidl.eci.lidl.plus' });
  const url = new URL(s.searchCalls()[0].url);
  expect(url.origin + url.pathname).toBe('https://www.lidl.nl/q/api/search');
  expect(Object.fromEntries(url.searchParams)).toEqual({ q: 'roomyoghurt', fetchsize: '12', locale: 'nl_NL', assortment: 'NL', version: 'v2.0.0' });
  expect(s.searchCalls()[0].headers).not.toHaveProperty('Authorization');
});

test('the site search asks for the media type lidl.nl serves (application/json alone is a 406)', async () => {
  const s = setup({ search: site(item('Roomyoghurt', 1.29)) });
  await s.run('roomyoghurt');
  expect(s.searchCalls()[0].headers).toMatchObject({ Accept: 'application/mindshift.search+json;version=2, application/json;q=0.9' });
});

test('not logged in: prices still come, no coupon request, no error', async () => {
  const s = setup({ search: site(item('Roomyoghurt', 1.29)), token: false });
  const q = await s.run('roomyoghurt');
  expect(q).toHaveLength(1);
  expect(q[0].offer).toBeUndefined();
  expect(s.couponCalls()).toHaveLength(0);
});

test('a coupons failure (401 twice, 503, network) leaves the prices; the download is cached for the day, a failure is tried once per day', async () => {
  for (const coupon of [[res(401), res(401)], [res(503)], [res(200, { nope: 1 })]]) {
    const q = await setup({ search: site(item('Roomyoghurt', 1.29)), coupon }).run('roomyoghurt');
    expect(q).toHaveLength(1);
  }
  const s = setup({ search: site(item('Roomyoghurt', 1.29)) });
  await s.run('roomyoghurt'); await s.run('roomyoghurt');
  expect(s.couponCalls()).toHaveLength(1);
  const f = setup({ search: site(item('Roomyoghurt', 1.29)), coupon: [res(503), res(200, coupons)] });
  await f.run('roomyoghurt');
  expect((await f.run('roomyoghurt'))[0].offer).toBeUndefined(); // the failure stands for the day
  expect(f.couponCalls()).toHaveLength(1);
});

test('coupons never log the owner out: two 401s leave the login and the refresh token in place', async () => {
  const m = new Map<string, string>([['lidl.refreshToken', 'r1']]);
  const secrets = { get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: string) => { m.set(k, v); }, delete: async (k: string) => { m.delete(k); } };
  const { db } = makeTestDb();
  const keeper = createTokenKeeper({ sourceId: 'lidl', persistAccess: true, secrets, db: () => db, refresh: async () => ({ accessToken: 'a2', refreshToken: 'r2', expiresIn: 3600 }) });
  const src = createLidlPriceSource({ keeper, appVersion: async () => null });
  const f = jest.fn(async (url: any) => String(url).includes('/promotionslist') ? res(401) : res(200, site(item('Roomyoghurt', 1.29))));
  expect(await src.search({ text: 'roomyoghurt' }, 'lidl', { fetch: f as any, now: NOW })).toHaveLength(1);
  expect(m.has('lidl.refreshToken')).toBe(true);
  expect((await getSourceRow(db, 'lidl'))?.status).not.toBe('not_logged_in');
});

test('search errors: 429, 5xx, a network error and an unexpected body are the price errors (never "not logged in")', async () => {
  await expect(setup({ searches: [res(429, {}, { 'retry-after': '20' })] }).run('melk')).rejects.toEqual(new PriceRateLimited(20000));
  await expect(setup({ searches: [res(503)] }).run('melk')).rejects.toEqual(new PriceSourceUnavailable('HTTP 503'));
  await expect(setup({ searches: [res(200, { items: 'nope' })] }).run('melk')).rejects.toBeInstanceOf(PriceSourceUnavailable);
  const s = setup();
  s.fetchFn.mockRejectedValueOnce(new TypeError('offline'));
  const err = await s.run('melk').catch((e) => e);
  expect(err).toBeInstanceOf(PriceSourceUnavailable);
  expect(err).not.toBeInstanceOf(PriceNotLoggedIn);
});

test('an item in a shape we do not know is skipped, not a failure', async () => {
  const body = { items: [{ gridbox: { data: { fullTitle: 'Melk' } } }, { nope: 1 }, ...site(item('Melk', 1.19)).items] };
  expect((await setup({ search: body }).run('melk')).map((x) => x.title)).toEqual(['Melk']);
});

test('the default adapter uses the process-wide receipt keeper (coupons only)', () => {
  expect(sharedLidlKeeper()).toBe(sharedLidlKeeper());
  expect(fs.readFileSync(path.join(__dirname, '..', 'index.ts'), 'utf8')).toMatch(/sharedLidlKeeper\(\)/);
});
