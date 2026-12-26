import fs from 'node:fs';
import path from 'node:path';
import { makeTestDb, seedTestRules } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { upsertAccount } from '@/data/repos/import';
import { accounts, shareSettlements, syncRuns, transactions } from '@/data/schema';
import { createHouseholdRow, addMember } from '@/sharing/repo';
import { useSession } from '@/state/session';
import { importStatementFiles, type ImportProgress } from '../importStatements';

jest.mock('expo-file-system', () => ({ File: jest.fn() }));
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk') })); // no TypeSafe key
const mockMaybeBackup = jest.fn(async (_db: unknown, _now: Date) => 'skipped');
jest.mock('@/integrations/backup/BackupService', () => ({ maybeBackup: (db: unknown, now: Date) => mockMaybeBackup(db, now) }));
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
  await importStatementFiles(db, uris, (p) => seen.push(p), { read: readText, fetchImpl: offline });
  return seen;
}

test('a month imports across two accounts, categorises by rule and reports counts; a re-import adds nothing', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await seedTestRules(db);
  const first = await run(db, ['full-month.xml']);
  expect(first.map((p) => p.stage)).toEqual(['reading', 'categorising', 'done']);
  // No provider is configured here, so merchants without a rule wait for the next run.
  expect(first.at(-1)).toMatchObject({ stage: 'done', summary: { newCount: 31, dupCount: 0 }, fixedFound: 0, skippedLlm: 'not-configured' });
  const done = first.at(-1) as Extract<ImportProgress, { stage: 'done' }>;
  expect(done.summary.accounts.map((a) => [a.iban, a.rows])).toEqual([['NL00ABNA0000001234', expect.any(Number)], ['NL00BUNQ0000009012', expect.any(Number)]]);
  expect(done.summary.accounts.reduce((n, a) => n + a.rows, 0)).toBe(31);
  expect(done.categorised).toBeGreaterThan(0);
  expect((await db.select().from(accounts)).map((a) => [a.iban, a.balanceCents])).toEqual([['NL00ABNA0000001234', 181240], ['NL00BUNQ0000009012', 24015]]);
  const rows = await db.select().from(transactions);
  expect(rows.find((r) => r.displayName === 'Albert Heijn')?.categorySource).toBe('rule');
  const again = await run(db, ['full-month.xml']);
  expect(again.at(-1)).toMatchObject({ stage: 'done', summary: { newCount: 0, dupCount: 31 } });
  expect(await db.select().from(syncRuns)).toHaveLength(2);
});

test('not a CAMT.053 file → error unknown-format, nothing written but the failed run', async () => {
  const { db } = makeTestDb();
  const seen: ImportProgress[] = [];
  await importStatementFiles(db, ['x.xml'], (p) => seen.push(p), { read: async () => '<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.03"/>' });
  expect(seen.at(-1)).toMatchObject({ stage: 'error', code: 'unknown-format', summary: { files: [{ name: 'x.xml', error: 'unknown-format', rows: 0 }] } });
  expect(await db.select().from(transactions)).toHaveLength(0);
  expect((await db.select().from(syncRuns))[0]).toEqual(expect.objectContaining({ job: 'camt', status: 'error' }));
});

test('an unreadable file → error read', async () => {
  const { db } = makeTestDb();
  const seen: ImportProgress[] = [];
  await importStatementFiles(db, ['gone.xml'], (p) => seen.push(p), { read: async () => { throw new Error('ENOENT'); } });
  expect(seen.at(-1)).toMatchObject({ stage: 'error', code: 'read' });
});

// Final review: rows a run could not finish (a later file in the same pick failed, or the LLM was
// unreachable) are picked up by the next import instead of waiting for the owner to save a key again.
test('one broken file in a pick: the others import, the summary names it, the next import adds nothing new', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await seedTestRules(db);
  const failed: ImportProgress[] = [];
  await importStatementFiles(db, ['full-month.xml', 'broken.xml'], (p) => failed.push(p), {
    read: async (uri) => (uri === 'broken.xml' ? '<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt>' : readText(uri)),
    fetchImpl: offline,
  });
  // The good file still imports; the broken one is named in the summary.
  expect(failed.at(-1)).toMatchObject({ stage: 'done', summary: { newCount: 31, files: [{ name: 'full-month.xml', error: null }, { name: 'broken.xml', error: 'malformed' }] } });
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
  await require('@/integrations/model').setTaskConfig(db, 'categorise', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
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

// Clarity C7, C-33: files of one import were taken from the bank together. An account without a booking for days is known up to the newest day of them all.
describe('the day up to which an import knows its accounts', () => {
  const mt = (iban: string, day: string) => ['ABNANL2A', '940', 'ABNANL2A', ':20:ABN AMRO BANK NV', `:25:${iban}`, ':28:1/1', `:60F:C${day}EUR10,00`, `:61:${day}${day.slice(2)}D1,00N526NONREF`, ':86:BEA', `:62F:C${day}EUR9,00`, '-'].join('\r\n');
  const days = async (db: ReturnType<typeof makeTestDb>['db']) => (await db.select().from(accounts)).map((a) => [a.balanceCents, a.balanceAsOf]);
  test('every account of it gets the newest closing day; a later import of one account leaves the other as it was', async () => {
    const { db } = makeTestDb();
    const read = (files: Record<string, string>) => importStatementFiles(db, Object.keys(files), () => {}, { read: async (u) => files[u], fetchImpl: offline });
    await read({ 'a.sta': mt('NL00ABNA0000000001', '261014'), 'b.sta': mt('NL00ABNA0000000002', '261003') });
    expect(await days(db)).toEqual([[900, '2026-10-14'], [900, '2026-10-14']]);
    await read({ 'c.sta': mt('NL00ABNA0000000001', '261020') });
    expect(await days(db)).toEqual([[900, '2026-10-20'], [900, '2026-10-14']]);
  });
  test('an old file keeps its own day: only one that ends at most 35 days earlier was taken from the bank with the newest (C-46)', async () => {
    const { db } = makeTestDb();
    const files: Record<string, string> = { 'a.sta': mt('NL00ABNA0000000001', '261013'), 'b.sta': mt('NL00ABNA0000000002', '251231'), 'c.sta': mt('NL00ABNA0000000003', '260908'), 'd.sta': mt('NL00ABNA0000000004', '260907') };
    await importStatementFiles(db, Object.keys(files), () => {}, { read: async (u) => files[u], fetchImpl: offline });
    expect(await days(db)).toEqual([[900, '2026-10-13'], [900, '2025-12-31'], [900, '2026-10-13'], [900, '2026-09-07']]);
  });
  test('an older file beside a newer one: the rows Kompas has after its closing day still come off, so it keeps that day (C-54)', async () => {
    const { db } = makeTestDb();
    const read = (files: Record<string, string>) => importStatementFiles(db, Object.keys(files), () => {}, { read: async (u) => files[u], fetchImpl: offline });
    await read({ 'b.sta': mt('NL00ABNA0000000002', '261010') });
    await read({ 'a.sta': mt('NL00ABNA0000000001', '261013'), 'b-old.sta': mt('NL00ABNA0000000002', '260920') });
    expect(await days(db)).toEqual([[900, '2026-09-20'], [900, '2026-10-13']]);
    // No row after its closing day: it was taken from the bank with the other one. A cost typed by hand is no row of the bank.
    await db.insert(transactions).values({ accountId: 1, bookingDate: '2026-10-12', amountCents: -500, descriptionRaw: 'x', merchantKey: 'x', source: 'manual', dedupeHash: 'x', createdAt: 't' });
    await read({ 'a.sta': mt('NL00ABNA0000000001', '261014'), 'b.sta': mt('NL00ABNA0000000002', '261011') });
    expect(await days(db)).toEqual([[900, '2026-10-14'], [900, '2026-10-14']]);
  });
  test('an account whose file has no balance is known up to that day too; one with a balance keeps the day of that', async () => {
    const { db } = makeTestDb();
    const a = { iban: 'NL00BUNQ0000000003', provider: 'camt', currency: 'EUR' };
    await upsertAccount(db, { ...a, balanceCents: null, balanceAsOf: '2026-10-05' });
    await upsertAccount(db, { ...a, balanceCents: null, balanceAsOf: '2026-10-14' });
    expect(await days(db)).toEqual([[null, '2026-10-14']]);
    await upsertAccount(db, { ...a, balanceCents: 500, balanceAsOf: '2026-10-15' });
    await upsertAccount(db, { ...a, balanceCents: null, balanceAsOf: '2026-10-20' });
    expect(await days(db)).toEqual([[500, '2026-10-15']]);
  });
});

// Phase 5 Task 10: the same import reads MT940 (ABN AMRO), sniffed from the content.
test('an MT940 statement imports once; a re-import adds nothing; merchants are read from :86:', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await seedTestRules(db);
  const readMt = async () => fs.readFileSync(path.join(process.cwd(), 'tests/fixtures/mt940/abnamro.sta'), 'utf8');
  const seen: ImportProgress[] = [];
  await importStatementFiles(db, ['abnamro.sta'], (p) => seen.push(p), { read: readMt, fetchImpl: offline });
  expect(seen.at(-1)).toMatchObject({ stage: 'done', summary: { newCount: 6, dupCount: 0 } });
  const again: ImportProgress[] = [];
  await importStatementFiles(db, ['abnamro.sta'], (p) => again.push(p), { read: readMt, fetchImpl: offline });
  expect(again.at(-1)).toMatchObject({ stage: 'done', summary: { newCount: 0, dupCount: 6 } });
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
    expect(seen.at(-1)).toMatchObject({ stage: 'done', summary: { newCount: 31, dupCount: 0 }, fixedFound: 0, skippedLlm: 'error' });
    const [r] = await db.select().from(syncRuns);
    expect([r.status, r.inserted, r.error]).toEqual(['ok', 31, 'categorise: unexpected']);
    expect(mockMaybeBackup).toHaveBeenCalledTimes(1);
  } finally {
    mockPostProcessFail.on = false;
  }
  // The rows wait uncategorised; the next import finishes them.
  const next = await run(db, ['full-month.xml']);
  expect(next.at(-1)).toMatchObject({ stage: 'done', summary: { newCount: 0 } });
  expect((await db.select().from(transactions)).find((t) => t.displayName === 'Albert Heijn')?.categorySource).toBe('rule');
});

// The owner's own exports (Sep 2026): ABN AMRO's CAMT.053 download is a ZIP with one file per day, named DDMMYY, and
// the MT940 download holds the same days. Each day imports once, in calendar order, whatever was picked.
const camtDay = (day: string, amount: string, nr: string, at: string) => `<?xml version="1.0"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt><Stmt><Acct><Id><IBAN>NL91ABNA0417164300</IBAN></Id></Acct>`
  + `<Bal><Tp><CdOrPrtry><Cd>CLBD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">100.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>${day}</Dt></Dt></Bal>`
  + `<Ntry><Amt Ccy="EUR">${amount}</Amt><CdtDbtInd>DBIT</CdtDbtInd><BookgDt><Dt>${day}</Dt></BookgDt><AcctSvcrRef>REF${day}</AcctSvcrRef>`
  + `<AddtlNtryInf>BEA, Google Pay                 Lidl 109 Veghel                 NR:${nr}, ${at}     VEGHEL                          KAARTNUMMER: **3308</AddtlNtryInf></Ntry></Stmt></BkToCstmrStmt></Document>`;
const mt940Days = [':20:ABN AMRO BANK NV', ':25:417164300', ':61:2606010601D87,34N526NONREF', ':86:BEA, Google Pay                 Lidl 109 Veghel', 'NR:87105686, 30.05.26/14:10     VEGHEL',
  ':61:2605040504D10,00N526NONREF', ':86:BEA, Google Pay   Lidl 109 Veghel   NR:1, 02.05.26/10:00   VEGHEL', ':62F:C260601EUR100,00', '-'].join('\r\n');

test('a ZIP of daily CAMT files and the MT940 of the same days import once, oldest first, with a summary', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const { zipSync, strToU8 } = require('fflate');
  // Picked order: 1 Jun before 4 May, as a DDMMYY file name sorts.
  const zip: Uint8Array = zipSync({ '010626.xml': strToU8(camtDay('2026-06-01', '87.34', '87105686', '30.05.26/14:10')), '040526.xml': strToU8(camtDay('2026-05-04', '10.00', '1', '02.05.26/10:00')) });
  const files: Record<string, Uint8Array | string> = { 'camt.zip': zip, 'MT940.STA': mt940Days };
  const seen: ImportProgress[] = [];
  await importStatementFiles(db, [{ uri: 'camt.zip', name: 'camt.zip' }, { uri: 'MT940.STA' }], (p) => seen.push(p), { read: async (u) => files[u], fetchImpl: offline });
  expect(seen.at(-1)).toMatchObject({
    stage: 'done',
    summary: {
      newCount: 2, dupCount: 2,
      files: [{ name: '010626.xml', error: null, rows: 1 }, { name: '040526.xml', error: null, rows: 1 }, { name: 'MT940.STA', error: null, rows: 2 }],
      accounts: [{ iban: 'NL91ABNA0417164300', from: '2026-05-04', to: '2026-06-01', rows: 2, inCents: 0, outCents: 9734 }],
    },
  });
  const rows = (await db.select().from(transactions)).sort((a, b) => a.id - b.id);
  expect(rows.map((r) => r.bookingDate)).toEqual(['2026-05-04', '2026-06-01']);
  expect(rows.map((r) => [r.merchantKey, r.displayName])).toEqual([['name:LIDL', 'Lidl'], ['name:LIDL', 'Lidl']]);
});

// ABN AMRO's MT940 cuts a long direct-debit text off before its IBAN; the CAMT.053 of the same day names it.
const mtIncasso = [':20:ABN AMRO BANK NV', ':25:417164300', ':61:2605040504D93,N247NONREF', ':86:SEPA INCASSO ALGEMEEN DOORLOPEND INCASSANT: NL43B2C091055420000',
  'NAAM: VATTENFALL KLANTENSERVICE  N.V.', 'MACHTIGING: M011000007194524     OMSCHRIJVING: 516605050712 FACTN', ':62F:C260504EUR100,00', '-'].join('\r\n');
const camtIncasso = `<?xml version="1.0"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt><Stmt><Acct><Id><IBAN>NL91ABNA0417164300</IBAN></Id></Acct>`
  + `<Ntry><Amt Ccy="EUR">93.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><BookgDt><Dt>2026-05-04</Dt></BookgDt><ValDt><Dt>2026-05-04</Dt></ValDt><AcctSvcrRef>R1</AcctSvcrRef>`
  + `<NtryDtls><TxDtls><RltdPties><Cdtr><Nm>Vattenfall Klantenservic</Nm></Cdtr><CdtrAcct><Id><IBAN>NL54INGB0000000503</IBAN></Id></CdtrAcct></RltdPties></TxDtls></NtryDtls>`
  + `<AddtlNtryInf>/TRTP/SEPA Incasso algemeen doorlopend/CSID/NL43B2C091055420000/NAME/Vattenfall Klantenservice N.V./IBAN/NL54INGB0000000503/EREF/X</AddtlNtryInf></Ntry></Stmt></BkToCstmrStmt></Document>`;

test('the same day in both formats: the CAMT row names the counterparty, in one pick or a later import', async () => {
  const files: Record<string, string> = { 'a.STA': mtIncasso, 'b.xml': camtIncasso };
  const read = async (u: string) => files[u];
  for (const order of [['a.STA', 'b.xml'], ['a.STA']]) {
    const { db } = makeTestDb();
    await seedTaxonomy(db);
    await importStatementFiles(db, order, () => undefined, { read, fetchImpl: offline });
    if (order.length === 1) await importStatementFiles(db, ['b.xml'], () => undefined, { read, fetchImpl: offline });
    const rows = await db.select().from(transactions);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ counterpartyIban: 'NL54INGB0000000503', merchantKey: 'iban:NL54INGB0000000503' });
  }
});

// Deep review S4: a parse error names a code and a line, never a value from the file.
test('S4: a bad MT940 amount reaches sync_runs without the IBAN, amount or reference', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const mt = ':20:X\n:25:NL91ABNA0417164300\n:28C:1\n:61:2609120912D12x34,56NTRFSECRETREF123\n:86:hello\n-';
  const seen: ImportProgress[] = [];
  await importStatementFiles(db, ['a.sta'], (p) => seen.push(p), { read: async () => mt, fetchImpl: offline });
  const [r] = await db.select().from(syncRuns);
  expect(r.error).not.toMatch(/NL91|12x34|SECRET/);
  expect(r.error).toMatch(/line 4/);
});

// Deep review S12: a ZIP with too many entries ends in a clean error, not an unbounded inflate.
test('S12: a ZIP with more than the entry cap is refused as a read error', async () => {
  const { zipSync } = require('fflate');
  const entries: Record<string, Uint8Array> = {};
  for (let i = 0; i < 501; i++) entries[`f${i}.xml`] = new Uint8Array([60]);
  const zip: Uint8Array = zipSync(entries);
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const seen: ImportProgress[] = [];
  await importStatementFiles(db, ['z.zip'], (p) => seen.push(p), { read: async () => zip, fetchImpl: offline });
  expect(seen.at(-1)).toMatchObject({ stage: 'error', summary: { files: [{ error: 'read' }] } });
});

// Deep review C14: a database error while saving the accounts ends in an error stage, not a hang on "reading".
test('C14: an upsertAccount failure reports an error stage', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const repo = require('@/data/repos/import');
  const spy = jest.spyOn(repo, 'upsertAccount').mockRejectedValueOnce(new Error('disk I/O error'));
  const seen = await run(db, ['full-month.xml']);
  spy.mockRestore();
  expect(seen.at(-1)).toMatchObject({ stage: 'error' });
  expect((await db.select().from(syncRuns))[0]).toMatchObject({ status: 'error', error: 'accounts: unexpected' });
});

// Found on two emulators: the credit that paid a settle-up was linked only on the next sync. The import runs the matcher itself.
test('an imported credit that equals a received settle-up links to it at once', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await seedTestRules(db);
  useSession.setState({ demo: true }); // the clock is 13 Sep 2026
  try {
    const now = new Date('2026-09-13T12:00:00Z');
    await createHouseholdRow(db, { name: 'Home', myMemberId: 'a'.repeat(32), now });
    for (const [id, name] of [['a'.repeat(32), 'Sam'], ['b'.repeat(32), 'Sara']]) await addMember(db, { id, name, color: 'brand', publicKey: 'x', joinedAt: now.toISOString() });
    await db.insert(shareSettlements).values({ fromId: 'b'.repeat(32), toId: 'a'.repeat(32), amountCents: 3371, day: '2026-09-12', createdAt: now.toISOString() });
    const xml = fs.readFileSync(path.join(process.cwd(), 'tests/fixtures/camt/overboeking-in.xml'), 'utf8').replace('2450.00', '33.71').replace(/2026-08-24/g, '2026-09-12');
    await importStatementFiles(db, ['credit.xml'], () => {}, { read: async () => xml, fetchImpl: offline });
    const [row] = await db.select().from(shareSettlements);
    expect(row.transactionId).not.toBeNull();
  } finally { useSession.setState({ demo: false }); }
});
