import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import migrations from '@/data/migrations/migrations';
import { seedTaxonomy } from '@/data/seed';
import { alerts, categories, commitments, contracts, incomeSources, transactions } from '@/data/schema';
import { cycleFor } from '@/engine/cycle';
import { cycleQuantities } from '@/engine/budget';
import type { Candidate } from '@/engine/recurring';
import { getSetting, setSetting } from '../settings';
import { upsertAccount, insertTransactions, type NewTransaction } from '../import';
import { loadCycleInputs } from '../engineInputs';
import { upsertContract, listContractSuggestions, removeContract } from '../contracts';
import { upsertCandidates, listDismissedKeys, deleteCommitment, deleteIncomeSource, saveCommitment, candidateFromTransaction } from '../planWrite';

const rent = (over: Partial<Candidate> = {}): Candidate => ({
  kind: 'commitment', merchantKey: 'name:RENT', displayName: 'Rent', cadence: 'monthly', medianAmountCents: 115000, typicalDay: 24, typicalMonth: null,
  occurrences: 6, firstSeen: '2026-04-24', lastSeen: '2026-08-24', seen: ['2026-08-24', '2026-07-24'], confidence: 1, suggestedCategoryId: null, role: null, ...over,
});
const salary = (over: Partial<Candidate> = {}): Candidate => rent({ kind: 'income', merchantKey: 'iban:NL01WERK', displayName: 'Employer B.V.', medianAmountCents: 330000, typicalDay: 25, role: 'primary-income', ...over });
const cycle = cycleFor(null, new Date('2026-09-15T10:00:00Z'), []);

const tx = (accountId: number, i: number, over: Partial<NewTransaction>): NewTransaction => ({
  accountId, bookingDate: '2026-08-24', valueDate: '2026-08-24', amountCents: -100, currency: 'EUR', counterpartyName: null, counterpartyIban: null, descriptionRaw: 'x',
  merchantKey: 'name:X', displayName: 'X', source: 'camt', externalRef: null, dedupeHash: `h${i}`, needsReview: 0, createdAt: '2026-09-13T00:00:00.000Z', ...over,
});

async function setup() {
  const t = makeTestDb();
  await seedTaxonomy(t.db);
  return t;
}

test('a detected rent is recorded at once and counts in the cycle with no confirm', async () => {
  const { db } = await setup();
  const before = cycleQuantities(await loadCycleInputs(db, cycle)).fixedRemainingCents;
  await upsertCandidates(db, [rent()], new Set());
  const [row] = await db.select().from(commitments);
  expect(row).toEqual(expect.objectContaining({ label: 'Rent', confirmed: 1, active: 1 }));
  const inputs = await loadCycleInputs(db, cycle);
  expect(inputs.commitments.map((c) => c.label)).toEqual(['Rent']);
  expect(cycleQuantities(inputs).fixedRemainingCents - before).toBe(115000);
});

test('a detected income is recorded confirmed; a first main income sets the payday, a later one does not move it', async () => {
  const { db } = await setup();
  await upsertCandidates(db, [salary()], new Set());
  expect((await db.select().from(incomeSources))[0]).toEqual(expect.objectContaining({ confirmed: 1, active: 1, isPrimary: 1 }));
  expect(await getSetting(db, 'payday')).toBe(25);
  await upsertCandidates(db, [salary({ merchantKey: 'iban:NL02OTHER', displayName: 'Other', typicalDay: 3 })], new Set());
  expect(await getSetting(db, 'payday')).toBe(25);
  expect((await db.select().from(incomeSources).where(eq(incomeSources.merchantKey, 'iban:NL02OTHER')))[0].isPrimary).toBe(0);
});

test('each recorded item raises one quiet Inbox line, once, that opens the item', async () => {
  const { db } = await setup();
  await upsertCandidates(db, [rent(), salary()], new Set());
  await upsertCandidates(db, [rent({ lastSeen: '2026-09-24' }), salary()], new Set());
  const rows = await db.select().from(alerts).where(eq(alerts.kind, 'new_recurring'));
  const [fixed] = await db.select({ id: commitments.id }).from(commitments);
  expect(rows).toHaveLength(2);
  const line = rows.find((r) => r.dedupeKey === `new_recurring:commitment:${fixed.id}`)!;
  expect(JSON.parse(line.payloadJson)).toEqual(expect.objectContaining({ label: 'Rent', amountCents: 115000, route: `/plan/fixed/${fixed.id}` }));
  expect(line.severity).toBe('info');
  expect(line.scheduledFor).toBeNull();
});

test('a yearly cost is announced as its monthly share', async () => {
  const { db } = await setup();
  await upsertCandidates(db, [rent({ merchantKey: 'name:INS', displayName: 'Insurance', cadence: 'yearly', medianAmountCents: 120000, typicalMonth: 3 })], new Set());
  const [a] = await db.select().from(alerts);
  expect(JSON.parse(a.payloadJson).amountCents).toBe(10000);
});

test('deleting a recorded item is remembered: the detector does not record it again; adding it by hand still works', async () => {
  const { db } = await setup();
  await upsertCandidates(db, [rent()], new Set());
  const [row] = await db.select().from(commitments);
  await deleteCommitment(db, row.id);
  expect(await db.select().from(commitments)).toEqual([]);
  const dismissed = await listDismissedKeys(db);
  expect(dismissed.has('commitment:name:RENT')).toBe(true);
  expect(await upsertCandidates(db, [rent({ lastSeen: '2026-09-24' })], dismissed)).toEqual({ inserted: 0, updated: 0 });
  expect(await db.select().from(commitments)).toEqual([]);
  const cat = (await db.select({ id: categories.id }).from(categories).limit(1))[0].id;
  const id = await saveCommitment(db, { label: 'Rent', amountCents: 115000, cadence: 'monthly', dueDay: 24, dueMonth: null, categoryId: cat });
  expect((await db.select().from(commitments).where(eq(commitments.id, id)))[0]).toEqual(expect.objectContaining({ confirmed: 1, active: 1 }));
  expect((await loadCycleInputs(db, cycle)).commitments.map((c) => c.label)).toEqual(['Rent']);
  expect(await upsertCandidates(db, [rent({ lastSeen: '2026-10-24' })], dismissed)).toEqual({ inserted: 0, updated: 0 });
  expect(await db.select().from(commitments)).toHaveLength(1);
});

test('deleting a fixed cost keeps its transactions and its contract; deleting an income remembers it too', async () => {
  const { db } = await setup();
  await upsertCandidates(db, [rent(), salary()], new Set());
  const [c] = await db.select().from(commitments);
  const [inc] = await db.select().from(incomeSources);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  await insertTransactions(db, [tx(accountId, 1, { amountCents: -115000, merchantKey: 'name:RENT', commitmentId: c.id } as Partial<NewTransaction>), tx(accountId, 2, { amountCents: 330000, merchantKey: 'iban:NL01WERK', incomeSourceId: inc.id } as Partial<NewTransaction>)]);
  const contractId = await upsertContract(db, { label: 'Rental contract', kind: 'anders', provider: 'Housing', commitmentId: c.id, endDate: null, noticeDays: 30 });
  await deleteCommitment(db, c.id);
  await deleteIncomeSource(db, inc.id);
  const txs = await db.select().from(transactions);
  expect(txs.map((t) => [t.commitmentId, t.incomeSourceId])).toEqual([[null, null], [null, null]]);
  expect((await db.select().from(contracts).where(eq(contracts.id, contractId)))[0]).toEqual(expect.objectContaining({ active: 1, commitmentId: null }));
  const dismissed = await listDismissedKeys(db);
  expect([...dismissed].sort()).toEqual(['commitment:name:RENT', 'income:iban:NL01WERK']);
  expect(await upsertCandidates(db, [rent(), salary()], dismissed)).toEqual({ inserted: 0, updated: 0 });
});

test('a hand-made fixed cost (no merchant key) deletes without a tombstone', async () => {
  const { db } = await setup();
  const cat = (await db.select({ id: categories.id }).from(categories).limit(1))[0].id;
  const id = await saveCommitment(db, { label: 'Gym', amountCents: 2900, cadence: 'monthly', dueDay: 1, dueMonth: null, categoryId: cat });
  await deleteCommitment(db, id);
  expect(await db.select().from(commitments)).toEqual([]);
  expect((await listDismissedKeys(db)).size).toBe(0);
});

test('deleting a contract stops it and its suggestion does not come back; the fixed cost stays', async () => {
  const { db } = await setup();
  await upsertCandidates(db, [rent({ merchantKey: 'name:ENECO', displayName: 'Eneco', jev: { kind: 'energy', kindConfidence: 0.95, contract: 'energy', contractConfidence: 0.95 } } as Partial<Candidate>)], new Set());
  const [c] = await db.select().from(commitments);
  expect(await listContractSuggestions(db)).toHaveLength(1);
  const id = await upsertContract(db, { label: 'Energy · Eneco', kind: 'energie', provider: 'Eneco', commitmentId: c.id, endDate: null, noticeDays: 30 });
  expect(await listContractSuggestions(db)).toHaveLength(0);
  await removeContract(db, id);
  expect((await db.select().from(contracts))[0].active).toBe(0);
  expect(await listContractSuggestions(db)).toHaveLength(0);
  expect(await db.select().from(commitments)).toHaveLength(1);
});

test('Mark as fixed cost records the row at once', async () => {
  const { db } = await setup();
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  await insertTransactions(db, [tx(accountId, 1, { bookingDate: '2026-08-11', amountCents: -899, merchantKey: 'name:DISNEY', displayName: 'Disney+' })]);
  const id = (await candidateFromTransaction(db, 1, 'commitment'))!;
  expect((await db.select().from(commitments).where(eq(commitments.id, id)))[0]).toEqual(expect.objectContaining({ confirmed: 1, active: 1 }));
});

test('migration 0034 confirms every active unconfirmed commitment and income; inactive rows and tombstones stay', async () => {
  const { db, raw } = await setup();
  const [cat] = await db.select({ id: categories.id }).from(categories).limit(1);
  raw.exec(`insert into commitments (label, amount_cents, cadence, category_id, confirmed, active) values ('a',1,'monthly',${cat.id},0,1),('b',1,'monthly',${cat.id},0,0),('c',1,'monthly',${cat.id},1,1)`);
  raw.exec(`insert into income_sources (label, amount_cents, cadence, confirmed, active, is_primary) values ('x',1,'monthly',0,1,0),('y',1,'monthly',0,0,0)`);
  await setSetting(db, 'recurring.dismissed.commitment:name:GONE', true);
  const sql = (migrations.migrations as Record<string, string>).m0034;
  for (const stmt of sql.split('--> statement-breakpoint')) raw.exec(stmt);
  expect((await db.select().from(commitments)).map((r) => [r.label, r.confirmed])).toEqual([['a', 1], ['b', 0], ['c', 1]]);
  expect((await db.select().from(incomeSources)).map((r) => [r.label, r.confirmed])).toEqual([['x', 1], ['y', 0]]);
  expect((await listDismissedKeys(db)).has('commitment:name:GONE')).toBe(true);
});

// Auto-record, payday: the main salary found by detection sets the payday itself; the owner's own choice always wins.
import { currentCycle } from '../engineInputs';
import { saveIncome } from '../planWrite';

test('a detected salary sets the payday and the cycles follow with no tap', async () => {
  const { db } = await setup();
  const now = new Date('2026-09-28T10:00:00Z');
  expect((await currentCycle(db, now)).cycle.start).toBe('2026-09-01'); // no payday: the calendar month
  await upsertCandidates(db, [salary()], new Set());
  expect(await getSetting(db, 'payday')).toBe(25);
  expect(await getSetting(db, 'payday.source')).toBe('detected');
  expect((await currentCycle(db, now)).cycle.start).toBe('2026-09-25');
});

test('while the payday is the detected one, a later detection moves it; once the owner changed it, it never does', async () => {
  const { db } = await setup();
  await upsertCandidates(db, [salary()], new Set());
  await upsertCandidates(db, [salary({ typicalDay: 23, lastSeen: '2026-10-23' })], new Set());
  expect(await getSetting(db, 'payday')).toBe(23);
  const [inc] = await db.select().from(incomeSources);
  expect(inc.dayOfMonth).toBe(23);
  await saveIncome(db, { id: inc.id, label: 'Salary', amountCents: 330000, cadence: 'monthly', dayOfMonth: 20, month: null, makePrimary: true });
  expect(await getSetting(db, 'payday.source')).toBe('manual');
  await upsertCandidates(db, [salary({ typicalDay: 26, lastSeen: '2026-11-26' })], new Set());
  expect(await getSetting(db, 'payday')).toBe(20);
  expect((await db.select().from(incomeSources))[0].dayOfMonth).toBe(20);
});

test('a payday the owner set first is never taken over by a detected salary', async () => {
  const { db } = await setup();
  await saveIncome(db, { label: 'Pay', amountCents: 100000, cadence: 'monthly', dayOfMonth: 20, month: null, makePrimary: true });
  await upsertCandidates(db, [salary()], new Set());
  expect(await getSetting(db, 'payday')).toBe(20);
  expect(await getSetting(db, 'payday.source')).toBe('manual');
});

test('no detected salary: no payday is set', async () => {
  const { db } = await setup();
  await upsertCandidates(db, [rent()], new Set());
  expect(await getSetting(db, 'payday')).toBeNull();
});

test('migration 0034 sets the payday of an install whose detection found a salary that was never confirmed', async () => {
  const { db, raw } = await setup();
  raw.exec(`insert into income_sources (label, amount_cents, cadence, day_of_month, confirmed, active, is_primary, detected_json) values ('Salary',330000,'monthly',23,0,1,0,'{"role":"primary-income"}'),('Other',100,'monthly',5,0,1,0,'{"role":null}')`);
  for (const stmt of (migrations.migrations as Record<string, string>).m0034.split('--> statement-breakpoint')) raw.exec(stmt);
  expect(await getSetting(db, 'payday')).toBe(23);
  expect(await getSetting(db, 'payday.source')).toBe('detected');
  expect((await db.select().from(incomeSources)).map((r) => [r.label, r.isPrimary, r.confirmed])).toEqual([['Salary', 1, 1], ['Other', 0, 1]]);
});

test('the migration leaves an existing payday alone', async () => {
  const { db, raw } = await setup();
  await setSetting(db, 'payday', 20);
  raw.exec(`insert into income_sources (label, amount_cents, cadence, day_of_month, confirmed, active, is_primary, detected_json) values ('Salary',330000,'monthly',23,0,1,0,'{"role":"primary-income"}')`);
  for (const stmt of (migrations.migrations as Record<string, string>).m0034.split('--> statement-breakpoint')) raw.exec(stmt);
  expect(await getSetting(db, 'payday')).toBe(20);
});

// Round 1 fixes.
test('a delete that fails midway leaves everything as it was: no tombstone, transactions still linked, row still there', async () => {
  const { db } = await setup();
  await upsertCandidates(db, [rent()], new Set());
  const [c] = await db.select().from(commitments);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  await insertTransactions(db, [tx(accountId, 1, { amountCents: -115000, merchantKey: 'name:RENT', commitmentId: c.id } as Partial<NewTransaction>)]);
  const real = db.delete.bind(db);
  const spy = jest.spyOn(db, 'delete').mockImplementation(((t: unknown) => { if (t === commitments) throw new Error('disk'); return real(t as never); }) as never);
  await expect(deleteCommitment(db, c.id)).rejects.toThrow('disk');
  spy.mockRestore();
  expect((await listDismissedKeys(db)).size).toBe(0);
  expect((await db.select().from(transactions))[0].commitmentId).toBe(c.id);
  expect(await db.select().from(commitments)).toHaveLength(1);
});

test('the same for an income', async () => {
  const { db } = await setup();
  await upsertCandidates(db, [salary()], new Set());
  const [inc] = await db.select().from(incomeSources);
  const real = db.delete.bind(db);
  const spy = jest.spyOn(db, 'delete').mockImplementation(((t: unknown) => { if (t === incomeSources) throw new Error('disk'); return real(t as never); }) as never);
  await expect(deleteIncomeSource(db, inc.id)).rejects.toThrow('disk');
  spy.mockRestore();
  expect((await listDismissedKeys(db)).size).toBe(0);
  expect(await db.select().from(incomeSources)).toHaveLength(1);
});

test('deleting an income drops its "Added to your plan" line; a detected payday stays, with its source', async () => {
  const { db } = await setup();
  await upsertCandidates(db, [salary()], new Set());
  const [inc] = await db.select().from(incomeSources);
  expect(await db.select().from(alerts).where(eq(alerts.dedupeKey, `new_recurring:income:${inc.id}`))).toHaveLength(1);
  await deleteIncomeSource(db, inc.id);
  expect(await db.select().from(alerts)).toEqual([]);
  expect(await getSetting(db, 'payday')).toBe(25);
  expect(await getSetting(db, 'payday.source')).toBe('detected');
});

test('deleting a fixed cost drops its "Added to your plan" line too', async () => {
  const { db } = await setup();
  await upsertCandidates(db, [rent()], new Set());
  const [c] = await db.select().from(commitments);
  await deleteCommitment(db, c.id);
  expect(await db.select().from(alerts)).toEqual([]);
});
