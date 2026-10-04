import fs from 'node:fs';
import path from 'node:path';
import { createCheckjebonSource } from '../index';
import * as parse from '../parse';
import { PriceSourceUnavailable } from '../../../types';
import { sourcesFor } from '../../../registry';

jest.mock('expo-file-system', () => ({ Paths: {}, File: jest.fn(), Directory: jest.fn() }));
jest.mock('expo-network', () => ({ getNetworkStateAsync: jest.fn(), NetworkStateType: { WIFI: 'WIFI' } }));

const SLICE = fs.readFileSync(path.join(__dirname, '..', '..', '..', '..', '..', '..', 'tests', 'fixtures', 'prices', 'checkjebon', 'supermarkets.slice.json'), 'utf8');

function fakes(o: { file: string | null; fetchedAt?: string; wifi: boolean; download?: string | Error }) {
  let stored = o.file == null ? null : { text: o.file, fetchedAt: o.fetchedAt! };
  const download = o.download ?? SLICE;
  return {
    get stored() { return stored; },
    fs: { read: async () => stored, write: jest.fn(async (text: string, fetchedAt: string) => { stored = { text, fetchedAt }; }) },
    network: async () => ({ wifi: o.wifi }),
    fetch: jest.fn(async () => { if (download instanceof Error) throw download; return { ok: true, status: 200, text: async () => download }; }) as unknown as jest.Mock & typeof fetch,
  };
}
const NOW = new Date('2026-10-04T20:00:00Z');
const src = (f: ReturnType<typeof fakes>) => createCheckjebonSource({ fs: f.fs, network: f.network });
const deps = (f: ReturnType<typeof fakes>, now = NOW) => ({ fetch: f.fetch, now });

test('searching the slice for halfvolle melk at the AH chain returns file quotes with size, unit and the file date', async () => {
  const f = fakes({ file: SLICE, fetchedAt: '2026-10-04T05:00:00Z', wifi: true });
  const q = await src(f).search({ text: 'halfvolle melk' }, 'ah', deps(f));
  expect(q[0]).toMatchObject({ kind: 'file', sourceId: 'checkjebon', unit: 'l', fetchedAt: '2026-10-04T05:00:00Z' });
  expect(q[0].priceCents).toBeGreaterThan(0);
  expect(q[0].unitPriceCents).toBe(Math.round(q[0].priceCents / q[0].sizeNorm!));
});

test('the source answers for every store a name can map to', () => {
  expect(sourcesFor('ah').map((s) => s.id)).toEqual(['checkjebon']);
  expect(sourcesFor('zzz')).toEqual([]);
});

test('not refreshed under 24 h; not downloaded off Wi-Fi even when stale', async () => {
  const f = fakes({ file: SLICE, fetchedAt: '2026-10-04T05:00:00Z', wifi: true });
  await src(f).search({ text: 'melk' }, 'ah', deps(f));
  expect(f.fetch).not.toHaveBeenCalled();
  const off = fakes({ file: SLICE, fetchedAt: '2026-09-01T05:00:00Z', wifi: false });
  const q = await src(off).search({ text: 'melk' }, 'ah', deps(off));
  expect(off.fetch).not.toHaveBeenCalled();
  expect(q.length).toBeGreaterThan(0);
  expect(q[0].fetchedAt).toBe('2026-09-01T05:00:00Z');
});

test('stale on Wi-Fi: one download, then the new date', async () => {
  const f = fakes({ file: SLICE, fetchedAt: '2026-09-01T05:00:00Z', wifi: true });
  const s = src(f);
  const q = await s.search({ text: 'melk' }, 'ah', deps(f));
  await s.search({ text: 'kaas' }, 'ah', deps(f));
  expect(f.fetch).toHaveBeenCalledTimes(1);
  expect(q[0].fetchedAt).toBe(NOW.toISOString());
  expect(f.fs.write).toHaveBeenCalledWith(SLICE, NOW.toISOString());
});

test('a malformed download keeps the old file; with no file it throws PriceSourceUnavailable', async () => {
  const f = fakes({ file: SLICE, fetchedAt: '2026-09-01T05:00:00Z', wifi: true, download: '{"not":"an array"}' });
  const q = await src(f).search({ text: 'melk' }, 'ah', deps(f));
  expect(q[0].fetchedAt).toBe('2026-09-01T05:00:00Z');
  expect(f.fs.write).not.toHaveBeenCalled();
  const none = fakes({ file: null, wifi: true, download: '{"not":"an array"}' });
  await expect(src(none).search({ text: 'melk' }, 'ah', deps(none))).rejects.toBeInstanceOf(PriceSourceUnavailable);
  const down = fakes({ file: null, wifi: true, download: new Error('offline') });
  await expect(src(down).search({ text: 'melk' }, 'ah', deps(down))).rejects.toBeInstanceOf(PriceSourceUnavailable);
  const cell = fakes({ file: null, wifi: false });
  await expect(src(cell).search({ text: 'melk' }, 'ah', deps(cell))).rejects.toBeInstanceOf(PriceSourceUnavailable);
});

test('a second search in the same process does not re-parse', async () => {
  const spy = jest.spyOn(parse, 'parseFile');
  const f = fakes({ file: SLICE, fetchedAt: '2026-10-04T05:00:00Z', wifi: true });
  const s = src(f);
  await s.search({ text: 'melk' }, 'ah', deps(f));
  await s.search({ text: 'kaas' }, 'jumbo', deps(f));
  expect(spy).toHaveBeenCalledTimes(1);
  spy.mockRestore();
});

test('size text forms parse; a product with no size text gives sizeNorm null', () => {
  expect(parse.parseSize('1 l')).toEqual({ size: 1, unit: 'l' });
  expect(parse.parseSize('0,75 l')).toEqual({ size: 0.75, unit: 'l' });
  expect(parse.parseSize('500 g')).toEqual({ size: 0.5, unit: 'kg' });
  expect(parse.parseSize('1.5 liter')).toEqual({ size: 1.5, unit: 'l' });
  expect(parse.parseSize('6 stuks')).toEqual({ size: 6, unit: 'pc' });
  expect(parse.parseSize('Per 350 g')).toEqual({ size: 0.35, unit: 'kg' });
  expect(parse.parseSize('3 x 200 ml')).toEqual({ size: 0.6, unit: 'l' });
  expect(parse.parseSize('per stuk')).toEqual({ size: 1, unit: 'pc' });
  expect(parse.parseSize('')).toEqual({ size: null, unit: null });
  expect(parse.parseSize('Per m')).toEqual({ size: null, unit: null });
});

test('a search over the slice replicated 100 times stays under 5 ms', async () => {
  const chains = JSON.parse(SLICE) as { d: unknown[] }[];
  const big = JSON.stringify(chains.map((c) => ({ ...c, d: Array.from({ length: 100 }, () => c.d).flat() })));
  const f = fakes({ file: big, fetchedAt: '2026-10-04T05:00:00Z', wifi: true });
  const s = src(f);
  await s.search({ text: 'melk' }, 'ah', deps(f)); // loads and parses
  const t = performance.now();
  const q = await s.search({ text: 'halfvolle melk' }, 'ah', deps(f));
  expect(q.length).toBeGreaterThan(0);
  expect(performance.now() - t).toBeLessThan(5);
});
