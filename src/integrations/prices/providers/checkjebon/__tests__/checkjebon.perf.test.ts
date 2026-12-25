// The checkjebon search's millisecond budget, apart from checkjebon.test.ts so it runs serially (tools/run-tests.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { createCheckjebonSource } from '../index';
import * as parse from '../parse';
import { timeBest } from '@/test-utils/perfClock';

jest.mock('expo-file-system', () => ({ Paths: {}, File: jest.fn(), Directory: jest.fn() }));
jest.mock('expo-network', () => ({ getNetworkStateAsync: jest.fn(), NetworkStateType: { WIFI: 'WIFI' } }));

const RAW = fs.readFileSync(path.join(__dirname, '..', '..', '..', '..', '..', '..', 'tests', 'fixtures', 'prices', 'checkjebon', 'supermarkets.slice.json'), 'utf8');
const NOW = new Date('2026-10-04T20:00:00Z');
const SHOPS = ['ah', 'dirk', 'jumbo', 'plus']; // the shops of the slice, whichever of them count in the app
/** The slice `times` over, in the form it is stored in. */
const stored = async (times: number) => {
  const raw = JSON.stringify((JSON.parse(RAW) as { d: unknown[] }[]).map((c) => ({ ...c, d: Array.from({ length: times }, () => c.d).flat() })));
  return JSON.stringify({ v: 2, etag: null, shops: SHOPS, dated: false, chains: (await parse.compactOf(raw, SHOPS)).map((c) => ({ ...c, changedAt: '2026-10-04T05:00:00.000Z' })) });
};
function fakes(o: { file: string; fetchedAt: string }) {
  const stored = { text: o.file, fetchedAt: o.fetchedAt };
  return { fs: { read: async () => stored, write: jest.fn(async () => undefined), touch: jest.fn(async () => undefined) }, network: async () => ({ wifi: true }), fetch: jest.fn() as unknown as typeof fetch };
}
const src = (f: ReturnType<typeof fakes>) => createCheckjebonSource({ fs: f.fs, network: f.network, shops: SHOPS });
const deps = (f: ReturnType<typeof fakes>) => ({ fetch: f.fetch, now: NOW });

test('a search over the slice replicated 100 times stays under 5 ms', async () => {
  const big = await stored(100);
  const f = fakes({ file: big, fetchedAt: '2026-10-04T05:00:00Z' });
  const s = src(f);
  await s.search({ text: 'melk' }, 'ah', deps(f)); // loads and parses
  // The budget is on the work, not on how busy the machine is: the fastest of nine searches, against a budget widened by the
  // machine's current speed (src/test-utils/perfClock.ts). One regression-sized slowdown (a scan of every row instead of
  // the index) slows all nine and is not in the reference.
  const { cost, load } = await timeBest(async () => { expect((await s.search({ text: 'halfvolle melk' }, 'ah', deps(f))).length).toBeGreaterThan(0); }, 9);
  expect(cost).toBeLessThan(5 * load);
});

// Moved here from checkjebon.test.ts: it builds and indexes the ~70k rows of the live file, a second or more of CPU that
// timed out (5 s) when 30 workers ran beside it. Alone, in the serial perf run, it is only a logged figure.
test('first search from the compact file (timing, logged)', async () => {
  const big = await stored(700); // over 100k rows: more than the shops that count have
  const f = fakes({ file: big, fetchedAt: '2026-10-04T05:00:00Z' });
  const t = performance.now();
  await src(f).search({ text: 'melk' }, 'ah', deps(f));
  // eslint-disable-next-line no-console
  console.log('first search from compact file, ~70k rows, ms:', Math.round(performance.now() - t));
});
