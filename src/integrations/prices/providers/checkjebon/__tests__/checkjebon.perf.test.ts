// The checkjebon search's millisecond budget, apart from checkjebon.test.ts so it runs serially (tools/run-tests.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { createCheckjebonSource } from '../index';
import * as parse from '../parse';

jest.mock('expo-file-system', () => ({ Paths: {}, File: jest.fn(), Directory: jest.fn() }));
jest.mock('expo-network', () => ({ getNetworkStateAsync: jest.fn(), NetworkStateType: { WIFI: 'WIFI' } }));

const RAW = fs.readFileSync(path.join(__dirname, '..', '..', '..', '..', '..', '..', 'tests', 'fixtures', 'prices', 'checkjebon', 'supermarkets.slice.json'), 'utf8');
const NOW = new Date('2026-10-04T20:00:00Z');
function fakes(o: { file: string; fetchedAt: string }) {
  const stored = { text: o.file, fetchedAt: o.fetchedAt };
  return { fs: { read: async () => stored, write: jest.fn(async () => undefined) }, network: async () => ({ wifi: true }), fetch: jest.fn() as unknown as typeof fetch };
}
const src = (f: ReturnType<typeof fakes>) => createCheckjebonSource({ fs: f.fs, network: f.network });
const deps = (f: ReturnType<typeof fakes>) => ({ fetch: f.fetch, now: NOW });

test('a search over the slice replicated 100 times stays under 5 ms', async () => {
  const chains = JSON.parse(RAW) as { d: unknown[] }[];
  const big = parse.toCompact(JSON.stringify(chains.map((c) => ({ ...c, d: Array.from({ length: 100 }, () => c.d).flat() }))));
  const f = fakes({ file: big, fetchedAt: '2026-10-04T05:00:00Z' });
  const s = src(f);
  await s.search({ text: 'melk' }, 'ah', deps(f)); // loads and parses
  const t = performance.now();
  const q = await s.search({ text: 'halfvolle melk' }, 'ah', deps(f));
  expect(q.length).toBeGreaterThan(0);
  expect(performance.now() - t).toBeLessThan(5);
});
