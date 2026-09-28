import fs from 'node:fs';
import path from 'node:path';
import { makeTestDb, seedTestRules } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { accounts, syncRuns, transactions } from '@/data/schema';
import { importCamtFiles, type ImportProgress } from '../importCamt';

jest.mock('expo-file-system', () => ({ File: jest.fn() }));
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk') })); // no TypeSafe key
const mockMaybeBackup = jest.fn(async (_db: unknown, _now: Date) => 'skipped');
jest.mock('@/services/backup/BackupService', () => ({ maybeBackup: (db: unknown, now: Date) => mockMaybeBackup(db, now) }));
// Post-processing is the real one unless a test makes it fail.
const mockPostProcessFail = { on: false };
jest.mock('@/services/sync/postProcess', () => {
  const actual = jest.requireActual('@/services/sync/postProcess');
  return { ...actual, postProcessNew: (...a: unknown[]) => (mockPostProcessFail.on ? Promise.reject(new Error('disk I/O error')) : actual.postProcessNew(...a)) };
});
const readText = async (uri: string) => fs.readFileSync(path.join(process.cwd(), 'tests/fixtures/camt', uri), 'utf8');
const offline = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;

async function run(db: ReturnType<typeof makeTestDb>['db'], uris: string[]) {
  const seen: ImportProgress[] = [];
  await importCamtFiles(db, uris, (p) => seen.push(p), { readText, fetchImpl: offline });
  return seen;
}

test('a month imports across two accounts, categorises by rule and reports counts; a re-import adds nothing', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await seedTestRules(db);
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

// Final review: rows a run could not finish (a later file in the same pick failed, or the LLM was
// unreachable) are picked up by the next import instead of waiting for the owner to save a key again.
test('rows left unprocessed by a failed multi-file import are finished by the next import', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await seedTestRules(db);
  const failed: ImportProgress[] = [];
  await importCamtFiles(db, ['full-month.xml', 'broken.xml'], (p) => failed.push(p), {
    readText: async (uri) => (uri === 'broken.xml' ? '<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt>' : readText(uri)),
    fetchImpl: offline,
  });
  expect(failed.at(-1)?.stage).toBe('error');
  expect((await db.select().from(transactions)).filter((r) => r.merchantKey === '').length).toBeGreaterThan(0);
  await run(db, ['bea.xml']);
  const rows = await db.select().from(transactions);
  expect(rows.filter((r) => r.merchantKey === '')).toEqual([]);
  expect(rows.find((r) => r.displayName === 'Albert Heijn')?.categorySource).toBe('rule');
});

test('merchants the LLM could not reach last time are offered to it again on the next import', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await seedTestRules(db);
  // A model is set up but offline (with no AI at all the rows would go under Overig for review instead).
  await require('@/integrations/llm/settings').setTaskConfig(db, 'categorise', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  await run(db, ['full-month.xml']);
  const open = (await db.select().from(transactions)).filter((r) => r.categoryId == null && !r.merchantKey.startsWith('transfer:')).map((r) => r.merchantKey);
  expect(open.length).toBeGreaterThan(0);
  const task = require('@/integrations/llm/tasks/categorise');
  const spy = jest.spyOn(task, 'categoriseMerchants');
  await run(db, ['bea.xml']);
  const offered = spy.mock.calls.flatMap((c) => c[1] as string[]);
  for (const k of open) expect(offered).toContain(k);
  spy.mockRestore();
});

// Phase 4 Task 10: every finished import ends with the automatic backup (it decides itself whether one is due).
test('a finished import runs the automatic backup after reporting done', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await seedTestRules(db);
  mockMaybeBackup.mockClear();
  const seen = await run(db, ['full-month.xml']);
  expect(seen.at(-1)?.stage).toBe('done');
  expect(mockMaybeBackup).toHaveBeenCalledTimes(1);
  expect(mockMaybeBackup.mock.calls[0][0]).toBe(db);
});

// Phase 5 Task 10: the same import reads MT940 (ABN AMRO), sniffed from the content.
test('an MT940 statement imports once; a re-import adds nothing; merchants are read from :86:', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await seedTestRules(db);
  const readMt = async () => fs.readFileSync(path.join(process.cwd(), 'tests/fixtures/mt940/abnamro.sta'), 'utf8');
  const seen: ImportProgress[] = [];
  await importCamtFiles(db, ['abnamro.sta'], (p) => seen.push(p), { readText: readMt, fetchImpl: offline });
  expect(seen.at(-1)).toMatchObject({ stage: 'done', newCount: 6, dupCount: 0, accounts: 1 });
  const again: ImportProgress[] = [];
  await importCamtFiles(db, ['abnamro.sta'], (p) => again.push(p), { readText: readMt, fetchImpl: offline });
  expect(again.at(-1)).toMatchObject({ stage: 'done', newCount: 0, dupCount: 6 });
  const rows = await db.select().from(transactions);
  expect(rows.map((r) => r.merchantKey).sort()).toEqual(expect.arrayContaining(['name:ALBERT HEIJN', 'name:LIDL', 'iban:NL00INGB0000012345', 'iban:NL00RABO0000077777']));
  expect((await db.select().from(accounts))[0].balanceCents).toBe(284230);
});

test('categorising failing after the rows are in reports done with the counts, not a failed import', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await seedTestRules(db);
  mockMaybeBackup.mockClear();
  mockPostProcessFail.on = true;
  try {
    const seen = await run(db, ['full-month.xml']);
    expect(seen.at(-1)).toEqual({ stage: 'done', newCount: 31, dupCount: 0, accounts: 2, fixedFound: 0, skippedLlm: 'error' });
    const [r] = await db.select().from(syncRuns);
    expect([r.status, r.inserted, r.error]).toEqual(['ok', 31, 'categorise: Error: disk I/O error']);
    expect(mockMaybeBackup).toHaveBeenCalledTimes(1);
  } finally {
    mockPostProcessFail.on = false;
  }
  // The rows wait uncategorised; the next import finishes them.
  const next = await run(db, ['full-month.xml']);
  expect(next.at(-1)).toEqual(expect.objectContaining({ stage: 'done', newCount: 0 }));
  expect((await db.select().from(transactions)).find((t) => t.displayName === 'Albert Heijn')?.categorySource).toBe('rule');
});
