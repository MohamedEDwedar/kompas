import { z } from 'zod';
import { PriceRateLimited, PriceSourceUnavailable } from '../../types';
import { checkStatus, getJson, parseSize, productSize, resolveDays, retryAfterMs } from '../common';

// Every size text in the recordings of 4 Oct 2026.
test.each([
  ['3 stuks', 3, 'pc'], ['per stuk', 1, 'pc'], ['12 stuks', 12, 'pc'], ['500 g', 0.5, 'kg'], ['ca. 1006 g', 1.006, 'kg'], ['5 kilo', 5, 'kg'], ['Per kilo', 1, 'kg'], ['Halve kilo', 0.5, 'kg'],
  ['1 l', 1, 'l'], ['1,5 l', 1.5, 'l'], ['1 liter', 1, 'l'], ['1000 ml', 1, 'l'], ['425 ml', 0.425, 'l'],
  ['12 x 0,33 l', 3.96, 'l'], ['12x100 ml', 1.2, 'l'], ['6 x 1.5 L', 9, 'l'], ['4 x 90 g', 0.36, 'kg'], ['2 x 100 g', 0.2, 'kg'], ['4 x 2.4 liter', 9.6, 'l'], ['8 x 0,25 l', 2, 'l'], ['430 gram.', 0.43, 'kg'],
  ['75 centiliter', 0.75, 'l'], ['500 mililiters', 0.5, 'l'], ['2 liters', 2, 'l'], ['400 grm', 0.4, 'kg'], // spellings of the public price file
])('parseSize %s', (text, size, unit) => expect(parseSize(text)).toEqual({ sizeNorm: size, unit }));
// Clarity C11 (S-33): what is counted is read as pieces, or 8 rolls and 16 rolls have the same unknown size.
test.each([
  ['8 rollen', 8], ['1 rol', 1], ['24 wasbeurten', 24], ['1 wasbeurt', 1], ['30 tabletten', 30], ['36 capsules', 36], ['20 zakjes', 20], ['12 plakjes', 12], ['10 plakken', 10], ['40 pads', 40], ['12 cups', 12], ['64 doekjes', 64], ['4 x 20 zakjes', 80],
])('parseSize %s: pieces', (text, size) => expect(parseSize(text)).toEqual({ sizeNorm: size, unit: 'pc' }));
test.each(['Tros', '4 porties', '', null, undefined])('parseSize %s has no size', (t) => expect(parseSize(t as string)).toEqual({ sizeNorm: null, unit: null }));

test('productSize: a multipack in the title beats the single unit in the subtitle; otherwise the subtitle, then the title tail', () => {
  expect(productSize('Campina Langlekker Halfvolle Melk Multipack Mini\'s 6 x 200 ml', '200 ml')).toEqual({ sizeNorm: 1.2, unit: 'l' });
  expect(productSize('Jumbo Gevulde Eieren Kerrie 4 Stuks', '105 g')).toEqual({ sizeNorm: 0.105, unit: 'kg' });
  expect(productSize('Jumbo Kipfilet 800 g', '')).toEqual({ sizeNorm: 0.8, unit: 'kg' });
  expect(productSize('Jumbo Kip Filetblokjes ca. 350g', '')).toEqual({ sizeNorm: 0.35, unit: 'kg' });
  expect(productSize('Campina Langlekker halfvolle melk 12 x  1 L', '12 x 1 liter')).toEqual({ sizeNorm: 12, unit: 'l' });
  expect(productSize('Jumbo Dole Bananen 5 Stuks', '')).toEqual({ sizeNorm: 5, unit: 'pc' });
  expect(productSize('Jumbo Fruit Pakket', '')).toEqual({ sizeNorm: null, unit: null });
  expect(productSize('Page Toiletpapier Original 8 Rollen', '')).toEqual({ sizeNorm: 8, unit: 'pc' });
  expect(productSize('Robijn Wasmiddel Color 24 wasbeurten', '')).toEqual({ sizeNorm: 24, unit: 'pc' });
});

// A date with no year: the end is the year nearest today, the start the latest year not after the end.
test('resolveDays', () => {
  const now = new Date('2026-10-05T10:00:00Z');
  expect(resolveDays({ d: 30, m: 9 }, { d: 6, m: 10 }, now)).toEqual({ from: '2026-09-30', until: '2026-10-06' });
  expect(resolveDays({ d: 7, m: 1 }, { d: 29, m: 12 }, now)).toEqual({ from: '2026-01-07', until: '2026-12-29' });
  expect(resolveDays({ d: 28, m: 12 }, { d: 3, m: 1 }, now)).toEqual({ from: '2026-12-28', until: '2027-01-03' });
  expect(resolveDays({ d: 5, m: 10 }, null, now)).toEqual({ from: '2026-10-05', until: null });
  expect(resolveDays(null, null, now)).toEqual({ from: null, until: null });
});

// A7: the one HTTP shape of the adapters: network, 429 (+ Retry-After), HTTP n, unexpected reply.
const Reply = z.object({ a: z.number() });
const res = (status: number, body: unknown = { a: 1 }, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });
const get = (r: Response | Error, opts?: { unauthorized: true }) => {
  const f = (async () => { if (r instanceof Error) throw r; return r; }) as unknown as typeof fetch;
  return opts ? getJson(f, 'https://x', {}, Reply, opts) : getJson(f, 'https://x', {}, Reply);
};

test('getJson returns the parsed body or throws the neutral errors', async () => {
  expect(await get(res(200))).toEqual({ a: 1 });
  await expect(get(new Error('boom'))).rejects.toEqual(new PriceSourceUnavailable('network'));
  await expect(get(res(429, {}, { 'retry-after': '20' }))).rejects.toEqual(new PriceRateLimited(20000));
  await expect(get(res(429))).rejects.toEqual(new PriceRateLimited(undefined));
  await expect(get(res(503))).rejects.toEqual(new PriceSourceUnavailable('HTTP 503'));
  await expect(get(res(200, { a: 'x' }))).rejects.toEqual(new PriceSourceUnavailable('unexpected reply'));
  await expect(get(new Response('<html>', { status: 200 }))).rejects.toEqual(new PriceSourceUnavailable('unexpected reply'));
  await expect(get(res(401))).rejects.toEqual(new PriceSourceUnavailable('HTTP 401'));
  expect(await get(res(401), { unauthorized: true })).toBe('unauthorized');
});
test('retryAfterMs and checkStatus', () => {
  expect(retryAfterMs(res(429, {}, { 'retry-after': '1.5' }))).toBe(1500);
  expect(retryAfterMs(res(429, {}, { 'retry-after': 'soon' }))).toBeUndefined();
  expect(() => checkStatus(299)).not.toThrow();
  expect(() => checkStatus(403)).toThrow(new PriceSourceUnavailable('HTTP 403'));
  expect(() => checkStatus(429)).toThrow(PriceRateLimited);
});
