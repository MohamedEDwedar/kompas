import fs from 'node:fs';
import path from 'node:path';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomyAndRules } from '@/data/seed';
import { accounts, syncRuns, transactions } from '@/data/schema';
import { importCamtFiles, type ImportProgress } from '../importCamt';

jest.mock('expo-file-system', () => ({ File: jest.fn() }));
const readText = async (uri: string) => fs.readFileSync(path.join(process.cwd(), 'tests/fixtures/camt', uri), 'utf8');
const offline = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;

async function run(db: ReturnType<typeof makeTestDb>['db'], uris: string[]) {
  const seen: ImportProgress[] = [];
  await importCamtFiles(db, uris, (p) => seen.push(p), { readText, fetchImpl: offline });
  return seen;
}

test('a month imports across two accounts, categorises by rule and reports counts; a re-import adds nothing', async () => {
  const { db } = makeTestDb();
  await seedTaxonomyAndRules(db);
  const first = await run(db, ['full-month.xml']);
  expect(first.map((p) => p.stage)).toEqual(['reading', 'categorising', 'done']);
  // No provider is configured here, so merchants without a rule wait for the next run.
  expect(first.at(-1)).toEqual({ stage: 'done', newCount: 31, dupCount: 0, accounts: 2, fixedFound: 0, skippedLlm: 'not-configured' });
  expect((await db.select().from(accounts)).map((a) => [a.iban, a.balanceCents])).toEqual([['NL00ABNA0000001234', 181240], ['NL00BUNQ0000009012', 24015]]);
  const rows = await db.select().from(transactions);
  expect(rows.find((r) => r.displayName === 'Albert Heijn')?.categorySource).toBe('rule');
  const again = await run(db, ['full-month.xml']);
  expect(again.at(-1)).toEqual(expect.objectContaining({ stage: 'done', newCount: 0, dupCount: 31 }));
  expect(await db.select().from(syncRuns)).toHaveLength(2);
});

test('not a CAMT.053 file → error not-camt053, nothing written but the failed run', async () => {
  const { db } = makeTestDb();
  const seen: ImportProgress[] = [];
  await importCamtFiles(db, ['x.xml'], (p) => seen.push(p), { readText: async () => '<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.03"/>' });
  expect(seen.at(-1)).toEqual({ stage: 'error', code: 'not-camt053' });
  expect(await db.select().from(transactions)).toHaveLength(0);
  expect((await db.select().from(syncRuns))[0]).toEqual(expect.objectContaining({ job: 'camt', status: 'error' }));
});

test('an unreadable file → error read', async () => {
  const { db } = makeTestDb();
  const seen: ImportProgress[] = [];
  await importCamtFiles(db, ['gone.xml'], (p) => seen.push(p), { readText: async () => { throw new Error('ENOENT'); } });
  expect(seen.at(-1)).toEqual({ stage: 'error', code: 'read' });
});
