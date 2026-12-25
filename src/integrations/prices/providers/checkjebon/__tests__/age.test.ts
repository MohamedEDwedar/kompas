import { createCheckjebonSource } from '../index';
import { PriceSourceUnavailable, PriceTooOld } from '../../../types';
import { sourcesFor } from '../../../registry';
import { log } from '@/lib/log';

jest.mock('expo-file-system', () => ({ Paths: {}, File: jest.fn(), Directory: jest.fn() }));
jest.mock('expo-network', () => ({ getNetworkStateAsync: jest.fn(), NetworkStateType: { WIFI: 'WIFI' } }));

// Clarity C11 step 1: the public price file holds no dates, and most shops in it have not changed for months. Which shops count,
// and since when a shop has the prices it has: a price that last changed more than 14 days ago is no current price, however
// lately the file was downloaded. The rows here are invented; the shapes are the file's.
type Row = { n: string; l: string; p: number | string; s?: string };
const milk = (p: number, o: Partial<Row> = {}): Row => ({ n: 'Halfvolle melk', l: 'melk-1', p, s: '1 l', ...o });
const bread: Row = { n: 'Volkoren brood', l: 'brood-1', p: 2.19, s: '800 g' };
const chain = (c: string, d: unknown[]) => ({ n: c.toLowerCase(), c, u: `https://shop.example/${c.toLowerCase()}/`, d });
const fileOf = (...chains: ReturnType<typeof chain>[]) => JSON.stringify(chains);

/** A phone and the place the file comes from: `file` is the file as it stands there, `committed` the day it was last changed (null: that question
 * is refused; `silent`: it is never answered). */
function world(file: string, committed: string | null, shops = ['jumbo', 'spar']) {
  const w = { file, committed, silent: false, shops, wifi: true, stored: null as { text: string; fetchedAt: string } | null, urls: [] as string[], writes: 0 };
  const seen: string[] = [];
  const fs = {
    read: async () => w.stored,
    write: async (text: string, fetchedAt: string) => { w.writes++; w.stored = { text, fetchedAt }; },
    touch: async (fetchedAt: string) => { w.stored = { text: w.stored!.text, fetchedAt }; },
  };
  const reply = (status: number, body: string, tag: string | null = null) => ({ ok: status === 200, status, headers: { get: (k: string) => (k.toLowerCase() === 'etag' ? tag : null) }, text: async () => body, json: async () => JSON.parse(body) });
  const fetch = (async (url: string, init?: { headers?: Record<string, string> }) => {
    w.urls.push(String(url));
    if (String(url).includes('api.github.com')) {
      if (w.silent) return new Promise(() => {});
      if (!w.committed) throw new Error('offline');
      return reply(200, JSON.stringify([{ commit: { committer: { date: w.committed } } }]));
    }
    if (!seen.includes(w.file)) seen.push(w.file);
    const tag = `W/"${seen.indexOf(w.file)}"`; // another file, another tag
    return init?.headers?.['If-None-Match'] === tag ? reply(304, '', tag) : reply(200, w.file, tag);
  }) as unknown as typeof globalThis.fetch;
  return Object.assign(w, {
    downloads: () => w.urls.filter((u) => !u.includes('api.github.com')).length,
    datesAsked: () => w.urls.filter((u) => u.includes('api.github.com')).length,
    /** A search in a new process: the stored copy is read again. */
    ask: (now: string, store = 'jumbo', text = 'melk') => createCheckjebonSource({ fs, network: async () => ({ wifi: w.wifi }), shops: w.shops }).search({ text }, store, { fetch, now: new Date(now) }),
  });
}
const first = '2026-10-01T10:00:00.000Z';
const committed = '2026-10-01T06:08:06Z';
const since = '2026-10-01T06:08:06.000Z';

test('a shop that is not on the list gives nothing, and its rows are not kept on the phone', async () => {
  const w = world(fileOf(chain('AH', [milk(1.09, { l: 'ah-melk' })]), chain('Jumbo', [milk(1.19)])), committed, ['jumbo']);
  expect(await w.ask(first, 'ah')).toEqual([]);
  expect(await w.ask(first)).toHaveLength(1);
  expect(w.stored!.text).toContain('melk-1');
  expect(w.stored!.text).not.toContain('ah-melk');
});

test('the app asks the file for the shops whose prices still change, and for no other', () => {
  const inFile = (store: string) => sourcesFor(store).some((s) => s.id === 'checkjebon');
  expect(['jumbo', 'spar', 'poiesz'].filter(inFile)).toEqual(['jumbo', 'spar', 'poiesz']);
  expect(['ah', 'lidl', 'plus', 'dirk', 'hoogvliet', 'dekamarkt', 'vomar', 'aldi', 'ekoplaza', 'coop', 'janlinders'].filter(inFile)).toEqual([]);
});

test('a price is dated the day the file was last changed, not the moment of the download', async () => {
  const w = world(fileOf(chain('Jumbo', [milk(1.19)])), committed);
  expect(await w.ask(first)).toEqual([expect.objectContaining({ priceCents: 119, kind: 'file', fetchedAt: since })]);
});

test('a frozen shop gives no price although the file was downloaded today', async () => {
  const w = world(fileOf(chain('Jumbo', [milk(1.19), bread]), chain('SPAR', [milk(1.29)])), committed);
  await w.ask(first);
  // Two weeks and a day later the file is new, but only SPAR's prices moved.
  w.file = fileOf(chain('Jumbo', [milk(1.19), bread]), chain('SPAR', [milk(1.35)]));
  w.committed = '2026-10-16T06:00:00Z';
  const today = '2026-10-16T10:00:00.000Z';
  await expect(w.ask(today)).rejects.toMatchObject({ days: 15 });
  await expect(w.ask(today)).rejects.toBeInstanceOf(PriceTooOld);
  expect(w.downloads()).toBe(2); // it was downloaded today
  expect(await w.ask(today, 'spar')).toEqual([expect.objectContaining({ priceCents: 135, fetchedAt: '2026-10-16T06:00:00.000Z' })]);
});

test('on the 14th day a price counts, to the end of that day here; on the 15th it does not', async () => {
  const w = world(fileOf(chain('Jumbo', [milk(1.19)])), committed);
  await w.ask(first);
  expect(await w.ask('2026-10-15T21:59:00.000Z')).toHaveLength(1); // 23:59 in Amsterdam
  await expect(w.ask('2026-10-15T22:01:00.000Z')).rejects.toBeInstanceOf(PriceTooOld); // 00:01 on the 16th
});

test('the age counts off Wi-Fi too, where no newer file can be had', async () => {
  const w = world(fileOf(chain('Jumbo', [milk(1.19)])), committed);
  await w.ask(first);
  w.wifi = false;
  expect(await w.ask('2026-10-15T10:00:00.000Z')).toHaveLength(1);
  await expect(w.ask('2026-10-16T10:00:00.000Z')).rejects.toBeInstanceOf(PriceTooOld);
});

test('one price that changed gives the shop a new day; the same prices in another order do not', async () => {
  const w = world(fileOf(chain('Jumbo', [milk(1.19), bread])), committed);
  await w.ask(first);
  w.file = fileOf(chain('Jumbo', [bread, milk(1.19)]));
  w.committed = '2026-10-03T06:00:00Z';
  expect((await w.ask('2026-10-03T10:00:00.000Z'))[0].fetchedAt).toBe(since);
  w.file = fileOf(chain('Jumbo', [bread, milk(1.2)]));
  w.committed = '2026-10-05T06:00:00Z';
  expect((await w.ask('2026-10-05T10:00:00.000Z'))[0]).toMatchObject({ priceCents: 120, fetchedAt: '2026-10-05T06:00:00.000Z' });
});

test('a file that has not changed is not downloaded again: only the time of asking is renewed', async () => {
  const w = world(fileOf(chain('Jumbo', [milk(1.19)])), committed);
  await w.ask(first);
  const text = w.stored!.text;
  expect((await w.ask('2026-10-03T10:00:00.000Z'))[0].fetchedAt).toBe(since);
  expect(w.stored).toEqual({ text, fetchedAt: '2026-10-03T10:00:00.000Z' });
  expect([w.writes, w.downloads(), w.datesAsked()]).toEqual([1, 2, 1]); // asked twice, sent once, dated once
  await w.ask('2026-10-03T20:00:00.000Z');
  expect(w.urls).toHaveLength(3); // asked less than a day ago: no request at all
});

test('nobody answers how old the file is: the moment of the download stands in', async () => {
  const w = world(fileOf(chain('Jumbo', [milk(1.19)])), null);
  expect((await w.ask(first))[0].fetchedAt).toBe(first);
});

// The review of steps 1 to 3 (S-6): React Native sets no time limit of its own.
test('the question how old the file is gets 10 seconds: a server that never answers does not hold the prices', async () => {
  const w = world(fileOf(chain('Jumbo', [milk(1.19)])), committed);
  w.silent = true;
  jest.useFakeTimers();
  try {
    let got: { fetchedAt: string }[] | null = null;
    void w.ask(first).then((q) => { got = q; });
    await jest.advanceTimersByTimeAsync(9_900);
    expect(got).toBeNull();
    await jest.advanceTimersByTimeAsync(200);
    expect(got).toEqual([expect.objectContaining({ priceCents: 119, fetchedAt: first })]);
    expect(jest.getTimerCount()).toBe(0);
  } finally { jest.useRealTimers(); }
});

test('a day that nobody could tell is asked again, also when the file has not changed, until it is known', async () => {
  const w = world(fileOf(chain('Jumbo', [milk(1.19)]), chain('SPAR', [milk(1.29)])), null);
  const late = '2026-10-14T10:00:00.000Z'; // the file is of 1 Oct
  expect((await w.ask(late))[0].fetchedAt).toBe(late); // the moment of the download stands in
  expect((await w.ask('2026-10-15T11:00:00.000Z'))[0].fetchedAt).toBe(late); // still nobody
  w.committed = committed;
  await expect(w.ask('2026-10-16T12:00:00.000Z')).rejects.toMatchObject({ days: 15 }); // now it is known: too old after all
  await expect(w.ask('2026-10-16T12:00:00.000Z', 'spar')).rejects.toBeInstanceOf(PriceTooOld);
  const questions = w.datesAsked();
  await expect(w.ask('2026-10-18T12:00:00.000Z')).rejects.toBeInstanceOf(PriceTooOld);
  expect(w.datesAsked()).toBe(questions); // known: not asked again
});

test('a known day is not made younger by a question that is answered later', async () => {
  const w = world(fileOf(chain('Jumbo', [milk(1.19)]), chain('SPAR', [milk(1.29)])), committed);
  await w.ask(first);
  w.file = fileOf(chain('Jumbo', [milk(1.19)]), chain('SPAR', [milk(1.35)]));
  w.committed = null;
  await w.ask('2026-10-03T10:00:00.000Z');
  w.committed = '2026-10-03T06:00:00Z';
  expect((await w.ask('2026-10-05T10:00:00.000Z', 'spar'))[0].fetchedAt).toBe('2026-10-03T06:00:00.000Z');
  expect((await w.ask('2026-10-05T10:00:00.000Z'))[0].fetchedAt).toBe(since); // Jumbo's prices are older than that commit
});

test.each([['the day is known by then', committed, since], ['nobody tells the day', null, '2026-10-03T10:00:00.000Z']])('a phone clock that was months ahead: put right, the file is asked for again and no price is of the future (%s)', async (_name, answer, day) => {
  const w = world(fileOf(chain('Jumbo', [milk(1.19)])), null);
  await w.ask('2027-01-25T10:00:00.000Z');
  w.committed = answer;
  expect((await w.ask('2026-10-03T10:00:00.000Z'))[0].fetchedAt).toBe(day);
  expect(w.stored!.fetchedAt).toBe('2026-10-03T10:00:00.000Z');
});

test.each([
  ['an empty file', '[]'],
  ['no list of shops', '{"supermarkets":[]}'],
  ['a page instead of the file', '<html>moved</html>'],
  ['renamed keys of a shop', JSON.stringify([{ name: 'Jumbo', products: [milk(1.5)] }])],
  ['renamed keys of a product', JSON.stringify([{ c: 'Jumbo', u: '', d: [{ title: 'Halfvolle melk', price: 1.5 }] }])],
  ['prices as text', fileOf(chain('Jumbo', [milk(1.5, { p: '1.50' })]))],
])('a changed file format never wipes the stored copy: %s', async (_name, changed) => {
  const w = world(fileOf(chain('Jumbo', [milk(1.19)]), chain('SPAR', [milk(1.29)])), committed);
  await w.ask(first);
  const before = w.stored;
  w.file = changed;
  w.committed = '2026-10-03T06:00:00Z';
  expect(await w.ask('2026-10-03T10:00:00.000Z')).toEqual([expect.objectContaining({ priceCents: 119, fetchedAt: since })]);
  expect(w.stored).toEqual(before);
  // Without a copy there is nothing to give, and that is a source that failed.
  const none = world(changed, committed);
  await expect(none.ask(first)).rejects.toBeInstanceOf(PriceSourceUnavailable);
  expect(none.stored).toBeNull();
});

test('one shop whose rows can no longer be read keeps the prices it had, with their day; the others are renewed', async () => {
  const w = world(fileOf(chain('Jumbo', [milk(1.19)]), chain('SPAR', [milk(1.29)])), committed);
  await w.ask(first);
  w.file = fileOf(chain('Jumbo', [milk(1.5, { p: '1.50' })]), chain('SPAR', [milk(1.35)]));
  w.committed = '2026-10-03T06:00:00Z';
  expect(await w.ask('2026-10-03T10:00:00.000Z')).toEqual([expect.objectContaining({ priceCents: 119, fetchedAt: since })]);
  expect(await w.ask('2026-10-03T10:00:00.000Z', 'spar')).toEqual([expect.objectContaining({ priceCents: 135, fetchedAt: '2026-10-03T06:00:00.000Z' })]);
});

test('a copy stored before prices had a day counts as none: downloaded again, and nothing is given from it off Wi-Fi', async () => {
  const w = world(fileOf(chain('Jumbo', [milk(1.19)])), committed);
  const old = { text: JSON.stringify({ chains: [{ id: 'jumbo', url: 'https://shop.example/', rows: [['Halfvolle melk', 99, 1, 'l', 'melk-1']] }] }), fetchedAt: first };
  w.stored = old;
  w.wifi = false;
  await expect(w.ask(first)).rejects.toBeInstanceOf(PriceSourceUnavailable);
  w.wifi = true;
  expect(await w.ask(first)).toEqual([expect.objectContaining({ priceCents: 119, fetchedAt: since })]);
  expect(w.stored).not.toEqual(old);
});

test('a shop added to the list is looked for although the file has not changed', async () => {
  const w = world(fileOf(chain('Jumbo', [milk(1.19)]), chain('SPAR', [milk(1.29)])), committed, ['jumbo']);
  await w.ask(first);
  w.shops = ['jumbo', 'spar'];
  expect(await w.ask('2026-10-03T10:00:00.000Z', 'spar')).toEqual([expect.objectContaining({ priceCents: 129 })]);
});

test('a size that stands in the name only is read there', async () => {
  const w = world(fileOf(chain('Jumbo', [milk(2.19, { n: 'Jumbo Halfvolle Melk 2 L', s: '' })])), committed);
  expect(await w.ask(first)).toEqual([expect.objectContaining({ sizeNorm: 2, unit: 'l', unitPriceCents: 110 })]);
});

test('the time the file takes to read is logged once, with its number of rows and nothing from them', async () => {
  const w = world(fileOf(chain('Jumbo', [milk(1.19), bread])), committed);
  const quiet = jest.spyOn(console, 'log').mockImplementation(() => {});
  const before = log.entries().length;
  await w.ask(first);
  await w.ask(first);
  quiet.mockRestore();
  expect(log.entries().slice(before).filter((e) => e.msg === 'prices.file parsed').map((e) => e.data)).toEqual([{ ms: expect.any(Number), rows: 2 }]);
});
