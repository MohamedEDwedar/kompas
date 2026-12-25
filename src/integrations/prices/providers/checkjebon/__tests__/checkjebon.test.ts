import fs from 'node:fs';
import path from 'node:path';
import { createCheckjebonSource } from '../index';
import * as parse from '../parse';
import { words } from '../../common';
import { PriceSourceUnavailable } from '../../../types';

jest.mock('expo-file-system', () => ({ Paths: {}, File: jest.fn(), Directory: jest.fn() }));
jest.mock('expo-network', () => ({ getNetworkStateAsync: jest.fn(), NetworkStateType: { WIFI: 'WIFI' } }));

const RAW = fs.readFileSync(path.join(__dirname, '..', '..', '..', '..', '..', '..', 'tests', 'fixtures', 'prices', 'checkjebon', 'supermarkets.slice.json'), 'utf8');
// The recorded slice is searched at the shops it holds, whichever of them still count in the app (age.test.ts).
const SHOPS = ['ah', 'dirk', 'jumbo', 'plus'];
const SINCE = '2026-10-04T05:00:00.000Z';
/** What the adapter stores on disk: the shops' rows, with the day of their prices. */
const storedForm = async (raw: string) => JSON.stringify({ v: 3, etag: null, shops: SHOPS, dated: false, chains: (await parse.compactOf(raw, SHOPS)).map((c) => ({ ...c, changedAt: SINCE })) });
let SLICE = '';
beforeAll(async () => { SLICE = await storedForm(RAW); });

function fakes(o: { file: string | null; fetchedAt?: string; wifi: boolean; download?: string | Error }) {
  let stored = o.file == null ? null : { text: o.file, fetchedAt: o.fetchedAt! };
  const download = o.download ?? RAW;
  return {
    get stored() { return stored; },
    fs: { read: async () => stored, write: jest.fn(async (text: string, fetchedAt: string) => { stored = { text, fetchedAt }; }), touch: jest.fn(async (fetchedAt: string) => { stored = { text: stored!.text, fetchedAt }; }) },
    network: async () => ({ wifi: o.wifi }),
    // nobody answers how old the file is: its prices are of the moment of the download
    fetch: jest.fn(async (url: string) => { if (download instanceof Error) throw download; if (dates(url)) throw new Error('no answer'); return { ok: true, status: 200, headers: { get: () => null }, text: async () => download }; }) as unknown as jest.Mock & typeof fetch,
  };
}
const dates = (url: unknown) => String(url).includes('api.github.com');
const downloads = (f: ReturnType<typeof fakes>) => (f.fetch as jest.Mock).mock.calls.filter(([url]) => !dates(url)).length;
const NOW = new Date('2026-10-04T20:00:00Z');
const src = (f: ReturnType<typeof fakes>) => createCheckjebonSource({ fs: f.fs, network: f.network, shops: SHOPS });
const deps = (f: ReturnType<typeof fakes>, now = NOW) => ({ fetch: f.fetch, now });

test('searching the slice for halfvolle melk at the AH chain returns file quotes with size, unit and the day of the prices', async () => {
  const f = fakes({ file: SLICE, fetchedAt: '2026-10-04T05:00:00Z', wifi: true });
  const q = await src(f).search({ text: 'halfvolle melk' }, 'ah', deps(f));
  expect(q[0]).toMatchObject({ kind: 'file', sourceId: 'checkjebon', unit: 'l', fetchedAt: SINCE });
  expect(q[0].priceCents).toBeGreaterThan(0);
  expect(q[0].unitPriceCents).toBe(Math.round(q[0].priceCents / q[0].sizeNorm!));
});

test('the recorded slice holds only what the project itself collected, no rows it took from another site', () => {
  expect((JSON.parse(RAW) as { c: string }[]).map((c) => c.c)).toEqual(['AH', 'Dirk', 'Jumbo', 'PLUS']);
});

test('not refreshed under 24 h; not downloaded off Wi-Fi even when stale', async () => {
  const f = fakes({ file: SLICE, fetchedAt: '2026-10-04T05:00:00Z', wifi: true });
  await src(f).search({ text: 'melk' }, 'ah', deps(f));
  expect(f.fetch).not.toHaveBeenCalled();
  const off = fakes({ file: SLICE, fetchedAt: '2026-09-01T05:00:00Z', wifi: false });
  const q = await src(off).search({ text: 'melk' }, 'ah', deps(off));
  expect(off.fetch).not.toHaveBeenCalled();
  expect(q.length).toBeGreaterThan(0);
  expect(q[0].fetchedAt).toBe(SINCE);
});

test('stale on Wi-Fi: one download; the prices are the same, so they keep their day', async () => {
  const f = fakes({ file: SLICE, fetchedAt: '2026-09-01T05:00:00Z', wifi: true });
  const s = src(f);
  const q = await s.search({ text: 'melk' }, 'ah', deps(f));
  await s.search({ text: 'kaas' }, 'ah', deps(f));
  expect(downloads(f)).toBe(1);
  expect(q[0].fetchedAt).toBe(SINCE);
  expect(f.fs.write).toHaveBeenCalledWith(SLICE, NOW.toISOString()); // the compact form, not the raw text
});

test('a malformed download keeps the old file; with no file it throws PriceSourceUnavailable', async () => {
  const f = fakes({ file: SLICE, fetchedAt: '2026-09-01T05:00:00Z', wifi: true, download: '{"not":"an array"}' });
  const q = await src(f).search({ text: 'melk' }, 'ah', deps(f));
  expect(q[0].fetchedAt).toBe(SINCE);
  expect(f.fs.write).not.toHaveBeenCalled();
  const none = fakes({ file: null, wifi: true, download: '{"not":"an array"}' });
  await expect(src(none).search({ text: 'melk' }, 'ah', deps(none))).rejects.toBeInstanceOf(PriceSourceUnavailable);
  const down = fakes({ file: null, wifi: true, download: new Error('offline') });
  await expect(src(down).search({ text: 'melk' }, 'ah', deps(down))).rejects.toBeInstanceOf(PriceSourceUnavailable);
  const cell = fakes({ file: null, wifi: false });
  await expect(src(cell).search({ text: 'melk' }, 'ah', deps(cell))).rejects.toBeInstanceOf(PriceSourceUnavailable);
});

test('a second search in the same process does not re-parse', async () => {
  const spy = jest.spyOn(parse, 'indexOf');
  const f = fakes({ file: SLICE, fetchedAt: '2026-10-04T05:00:00Z', wifi: true });
  const s = src(f);
  await s.search({ text: 'melk' }, 'ah', deps(f));
  await s.search({ text: 'kaas' }, 'jumbo', deps(f));
  expect(spy).toHaveBeenCalledTimes(1);
  spy.mockRestore();
});

test('the compact file round-trips: download, store, a new process reads it and answers the same quotes', async () => {
  const f = fakes({ file: null, wifi: true });
  const first = await src(f).search({ text: 'melk' }, 'ah', deps(f));
  expect(f.stored!.text.length).toBeLessThan(RAW.length);
  const again = fakes({ file: f.stored!.text, fetchedAt: f.stored!.fetchedAt, wifi: false });
  expect(await src(again).search({ text: 'melk' }, 'ah', deps(again))).toEqual(first);
  expect(again.fetch).not.toHaveBeenCalled();
});

test('the chunked build gives the same index as an unchunked one', async () => {
  const chains = JSON.parse(RAW) as { d: unknown[] }[];
  const data = parse.storedOf(await storedForm(JSON.stringify(chains.map((c) => ({ ...c, d: Array.from({ length: 30 }, () => c.d).flat() }))))); // > 2 000 rows
  const idx = await parse.indexOf(data);
  for (const c of data.chains) {
    const chain = idx.get(c.id)!;
    const expected = new Map<string, number>();
    for (const r of c.rows) for (const w of words(r[0])) expected.set(w, (expected.get(w) ?? 0) + 1);
    expect(new Map([...chain.words].map(([w, rows]) => [w, rows.length]))).toEqual(expected);
  }
});

test('a corrupt stored file is re-downloaded on Wi-Fi', async () => {
  const f = fakes({ file: '{"chains":', fetchedAt: '2026-10-04T05:00:00Z', wifi: true });
  const q = await src(f).search({ text: 'melk' }, 'ah', deps(f));
  expect(downloads(f)).toBe(1);
  expect(q[0].fetchedAt).toBe(NOW.toISOString());
});

test('a copy from before "8 rollen" was read is asked for again (S-45): its rows hold no size for them', async () => {
  const f = fakes({ file: SLICE.replace('"v":3', '"v":2'), fetchedAt: '2026-10-04T05:00:00Z', wifi: true });
  await src(f).search({ text: 'melk' }, 'ah', deps(f));
  expect([downloads(f), JSON.parse(f.stored!.text).v]).toEqual([1, 3]);
});

test('S6: a malformed row is skipped, the rest of the file still answers', async () => {
  const rows = JSON.parse(RAW) as { n: string; c?: string; d: unknown[] }[];
  const bad = rows.map((c, i) => (i ? c : { ...c, d: [{ n: 42, l: 'x', p: 1 }, { n: 'Melk', p: 1 }, { n: 'Melk', l: 'x', p: '1' }, null, ...c.d] }));
  expect((await parse.compactOf(JSON.stringify(bad), SHOPS)).map((c) => c.sum)).toEqual((await parse.compactOf(RAW, SHOPS)).map((c) => c.sum));
});

test('S6: a failed download is not retried within the hour, retried after it', async () => {
  const f = fakes({ file: null, wifi: true, download: new Error('offline') });
  const s = src(f);
  await expect(s.search({ text: 'melk' }, 'ah', deps(f))).rejects.toBeInstanceOf(PriceSourceUnavailable);
  await expect(s.search({ text: 'kaas' }, 'ah', deps(f))).rejects.toBeInstanceOf(PriceSourceUnavailable);
  expect(downloads(f)).toBe(1);
  await expect(s.search({ text: 'kaas' }, 'ah', deps(f, new Date(NOW.getTime() + 61 * 60_000)))).rejects.toBeInstanceOf(PriceSourceUnavailable);
  expect(downloads(f)).toBe(2);
});

test('S9: a download is parsed once (the compact text is only written, never parsed again)', async () => {
  const f = fakes({ file: null, wifi: true });
  const spy = jest.spyOn(JSON, 'parse');
  await src(f).search({ text: 'melk' }, 'ah', deps(f));
  const n = spy.mock.calls.length;
  spy.mockRestore();
  expect(n).toBe(1);
});

test('S6: with an old file on Wi-Fi, a failed refresh answers from the old file and is not retried within the hour either', async () => {
  const f = fakes({ file: SLICE, fetchedAt: '2026-09-01T05:00:00Z', wifi: true, download: new Error('offline') });
  const s = src(f);
  expect((await s.search({ text: 'melk' }, 'ah', deps(f))).length).toBeGreaterThan(0);
  expect((await s.search({ text: 'kaas' }, 'ah', deps(f))).length).toBeGreaterThan(0);
  expect(downloads(f)).toBe(1);
  await s.search({ text: 'kaas' }, 'ah', deps(f, new Date(NOW.getTime() + 61 * 60_000)));
  expect(downloads(f)).toBe(2);
});
