import { BridgeUnavailable } from '../../../../receipts/providers/jumbo/bridge';
import { PriceRateLimited, PriceSourceUnavailable } from '../../../types';
import { createJumboPriceSource } from '../index';
import cfg from '../../../../../../config/jumbo.json';
import cola from '../../../../../../tests/fixtures/prices/jumbo/search-coca-cola.json';
import melk from '../../../../../../tests/fixtures/prices/jumbo/search-halfvolle-melk.json';
import kip from '../../../../../../tests/fixtures/prices/jumbo/search-kipfilet.json';

// Recorded live on 4 Oct 2026: the SearchProducts persisted query, through the jumbo.com WebView bridge.
const NOW = new Date('2026-10-05T10:00:00Z');
function setup(reply: { status: number; body: string } | Error) {
  const calls: { path: string; headers: Record<string, string> }[] = [];
  const bridge = { get: jest.fn(async (path: string, headers: Record<string, string>) => { calls.push({ path, headers }); if (reply instanceof Error) throw reply; return reply; }) };
  const src = createJumboPriceSource({ bridge });
  return { calls, bridge, run: (text = 'melk') => src.search({ text }, 'jumbo', { fetch: jest.fn() as any, now: NOW }) };
}
const ok = (b: unknown) => ({ status: 200, body: JSON.stringify(b) });
const one = (over: Record<string, unknown>) => ({ data: { searchProducts: { products: [{ title: 'Jumbo Test 500 g', subtitle: '', sponsored: false, availability: { isAvailable: true }, price: { price: 300, promoPrice: null }, promotions: [], ...over }] } } });
const sizeOf = async (over: Record<string, unknown>) => { const [q] = await setup(ok(one(over))).run(); return { sizeNorm: q.sizeNorm, unit: q.unit }; };
const only = <T extends { title: string }>(qs: T[], title: string): T => qs.find((q) => q.title === title)!;

test('prices are cents; the size comes from the subtitle, then the title', async () => {
  const q = await setup(ok(kip)).run('kipfilet');
  expect(only(q, 'Jumbo Kipfilet 800 g')).toMatchObject({ store: 'jumbo', priceCents: 959, sizeNorm: 0.8, unit: 'kg', unitPriceCents: 1199, kind: 'app', sourceId: 'jumbo', fetchedAt: NOW.toISOString() });
  expect(only(q, 'Jumbo Kipfilet ca. 600g')).toMatchObject({ priceCents: 828, sizeNorm: 0.6, unit: 'kg' });
  expect(await sizeOf({ title: 'Scharreleieren 12 Stuks', subtitle: null })).toEqual({ sizeNorm: 12, unit: 'pc' });
  expect(await sizeOf({ title: 'Jumbo Biologisch Witte Eieren S/M/L 10 Stuks', subtitle: '430 gram.' })).toEqual({ sizeNorm: 0.43, unit: 'kg' });
});

test('a multipack in the title beats the single unit in the subtitle', async () => {
  expect(await sizeOf({ title: "Campina Langlekker Halfvolle Melk Multipack Mini's 6 x 200 ml", subtitle: '200 ml' })).toEqual({ sizeNorm: 1.2, unit: 'l' });
  const c = await setup(ok(cola)).run('cola');
  expect(only(c, 'Coca-Cola Original Taste 5+1 Gratis PET Fles 6 x 1,5 L')).toMatchObject({ priceCents: 1145, sizeNorm: 9, unit: 'l', unitPriceCents: 127 });
});

test('promotion tags map to offers; the price stays the regular one', async () => {
  const k = await setup(ok(kip)).run('kipfilet');
  expect(only(k, 'Jumbo Scharrel Kipfilet 120 g')).toMatchObject({ priceCents: 289, offer: { kind: 'x_for_y', x: 2, yCents: 500, text: '2 voor 5,00', validFrom: null, validUntil: null } });
  expect(only(k, 'Jumbo Kip Filetblokjes ca. 350g')).toMatchObject({ priceCents: 639, sizeNorm: 0.35, offer: { kind: 'fixed_price', priceCents: 449, text: 'voor 4,49 per 350 gram', validFrom: '2026-09-30', validUntil: '2026-10-06' } });
  const m = await setup(ok(melk)).run('melk');
  expect(only(m, 'Campina Halfvolle Melk Voordeelpack 4 x 2.4 L')).toMatchObject({ priceCents: 1076, offer: { kind: 'percent', percent: 10, text: '10% korting', validFrom: '2026-09-09', validUntil: '2026-10-06' } });
  const c = await setup(ok(cola)).run('cola');
  expect(only(c, 'Coca-Cola Original Taste 10+2 Gratis 12 x 250 ml').offer).toMatchObject({ kind: 'n_plus_m', n: 10, m: 2 });
});

test('promotion dates have no year: the end is the nearest to today, the start never after it', async () => {
  const c = await setup(ok(cola)).run('cola');
  expect(only(c, 'Coca-Cola Original Taste 5+1 Gratis PET Fles 6 x 1,5 L').offer).toMatchObject({ validFrom: '2026-01-07', validUntil: '2026-12-29' }); // "7 jan" to "29 dec"
});

test('delivery deals (bezorgkorting, gratis bezorging) are no offer in a shop', async () => {
  for (const text of ['€ 1,50 bezorgkorting', 'Gratis bezorging​']) {
    const [q] = await setup(ok(one({ price: { price: 649, promoPrice: null }, promotions: [{ tags: [{ text }], start: null, end: null }] }))).run();
    expect(q.offer).toBeUndefined();
    expect(q.priceCents).toBe(649);
  }
});

test('sponsored and unavailable products are skipped; at most 10 are kept, in relevance order', async () => {
  const m = await setup(ok(melk)).run('melk');
  expect(m.map((x) => x.title)).not.toContain('Campina Langlekker Halfvolle Melk 1 L'); // recorded as sponsored
  expect(m).toHaveLength(10);
  expect(m[0].title).toBe('Jumbo Verse Halfvolle Melk 1 L');
  expect(await setup(ok(one({ availability: { isAvailable: false } }))).run()).toEqual([]);
  expect(await setup(ok(one({ sponsored: true }))).run()).toEqual([]);
  expect(await setup(ok(one({ price: { price: 0, promoPrice: null } }))).run()).toEqual([]);
});

test('a promoPrice with a text we cannot read becomes a fixed price; with no tag, no text', async () => {
  const [a] = await setup(ok(one({ price: { price: 300, promoPrice: 250 }, promotions: [{ tags: [{ text: 'Pak maar mee' }], start: null, end: null }] }))).run();
  expect(a).toMatchObject({ priceCents: 300, offer: { kind: 'fixed_price', priceCents: 250, text: 'Pak maar mee' } });
  const [b] = await setup(ok(one({ price: { price: 300, promoPrice: 250 } }))).run();
  expect(b.offer).toMatchObject({ kind: 'fixed_price', priceCents: 250, text: '' });
  const [u] = await setup(ok(one({ promotions: [{ tags: [{ text: 'Pak maar mee' }], start: null, end: null }] }))).run();
  expect(u.offer).toMatchObject({ kind: 'unknown', text: 'Pak maar mee' });
});

test('errors map to the price errors', async () => {
  await expect(setup(new BridgeUnavailable('x')).run()).rejects.toEqual(new PriceSourceUnavailable('open the Jumbo sign-in once'));
  await expect(setup({ status: 403, body: '' }).run()).rejects.toEqual(new PriceSourceUnavailable('HTTP 403')); // Akamai
  await expect(setup({ status: 200, body: '<html>blocked</html>' }).run()).rejects.toBeInstanceOf(PriceSourceUnavailable);
  await expect(setup(ok({ errors: [{ message: 'PersistedQueryNotFound' }] })).run()).rejects.toBeInstanceOf(PriceSourceUnavailable);
  await expect(setup({ status: 429, body: '' }).run()).rejects.toBeInstanceOf(PriceRateLimited);
  await expect(setup({ status: 503, body: '' }).run()).rejects.toBeInstanceOf(PriceSourceUnavailable);
  await expect(setup(new Error('timeout')).run()).rejects.toBeInstanceOf(PriceSourceUnavailable);
});

test('the request is the recorded persisted query: exact variables, the search client headers, only the query words', async () => {
  const s = setup(ok(kip));
  await s.run('halfvolle melk');
  const { path, headers } = s.calls[0];
  const url = new URL('https://x' + path);
  expect(url.pathname).toBe('/api/graphql');
  expect(url.searchParams.get('operationName')).toBe('SearchProducts');
  const friendly = '?searchType=keyword&searchTerms=halfvolle+melk';
  expect(JSON.parse(url.searchParams.get('variables')!)).toEqual({
    input: { searchType: 'KEYWORD', searchTerms: 'halfvolle melk', friendlyUrl: friendly, offSet: 0, currentUrl: `/producten/${friendly}`, previousUrl: '', bloomreachCookieId: '' },
    shelfTextInput: { searchType: 'KEYWORD', friendlyUrl: friendly },
    withFacetChildren: false,
  });
  expect(JSON.parse(url.searchParams.get('extensions')!)).toEqual({ persistedQuery: { version: 1, sha256Hash: '6d88ecdd5a15ea52cb9c6e1e92f8206b36ac2636521fe66c80a9d89ba7d08453' } });
  expect(headers).toEqual({ 'apollographql-client-name': 'JUMBO_WEB-search', 'apollographql-client-version': 'master-v39.1.0-web', 'x-source': 'JUMBO_WEB-search', 'content-type': 'application/json' });
});

test('a query with special characters is encoded in the friendly url', async () => {
  const s = setup(ok(kip));
  await s.run('crème & fraîche');
  const v = JSON.parse(new URL('https://x' + s.calls[0].path).searchParams.get('variables')!);
  expect(v.input.searchTerms).toBe('crème & fraîche');
  expect(v.input.friendlyUrl).toBe('?searchType=keyword&searchTerms=cr%C3%A8me+%26+fra%C3%AEche');
});

test('the shipped config carries the search hash and its client name', () => {
  expect(cfg.priceQueries.search).toMatch(/^[0-9a-f]{64}$/);
  expect(cfg.priceQueries.clientName).toBe('JUMBO_WEB-search');
  expect(JSON.stringify(cfg)).not.toMatch(/UNVERIFIED/);
});

test('C4: an unreadable promotion text with a lower shop price keeps the promotion dates', async () => {
  const [q] = await setup(ok(one({
    price: { price: 300, promoPrice: 250 },
    promotions: [{ tags: [{ text: 'Weekendknaller' }], start: { date: 30, monthShort: 'sep' }, end: { date: 6, monthShort: 'okt' } }],
  }))).run();
  expect(q.offer).toMatchObject({ kind: 'fixed_price', priceCents: 250, validFrom: '2026-09-30', validUntil: '2026-10-06' });
});
