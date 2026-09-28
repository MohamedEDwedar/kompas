import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomyAndRules } from '@/data/seed';
import { categories, commitments, cycles, incomeSources, referenceBudgets, transactions } from '@/data/schema';
import { upsertAccount, insertTransactions } from '@/data/repos/import';
import { setSetting } from '@/data/repos/settings';
import { linkRecurringTransactions } from '@/data/repos/planWrite';
import { listSalaryDates, loadCycleInputs } from '@/data/repos/engineInputs';
import { ensureCurrentCycle, listClosedCycles } from '@/data/repos/cycles';
import { cycleFor } from '@/engine/cycle';
import { cycleQuantities } from '@/engine/budget';
import { planRollover, rolloverCyclesIfNeeded } from '../rollover';

test('planRollover closes every open cycle that ended before today', () => {
  expect(planRollover([{ id: 1, end: '2026-08-23' }, { id: 2, end: '2026-09-23' }], '2026-09-24')).toEqual([1, 2]);
  expect(planRollover([{ id: 2, end: '2026-09-23' }], '2026-09-13')).toEqual([]);
});

async function twoCycles() {
  const { db } = makeTestDb();
  await seedTaxonomyAndRules(db);
  const cat = async (key: string) => (await db.select({ id: categories.id }).from(categories).where(eq(categories.key, key)))[0].id;
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR', balanceCents: 181240, balanceAsOf: '2026-09-12' });
  await db.insert(incomeSources).values({ label: 'Salaris', amountCents: 245000, cadence: 'monthly', dayOfMonth: 24, isPrimary: 1, confirmed: 1, active: 1, merchantKey: 'iban:NL01' });
  await db.insert(commitments).values({ label: 'Huur', amountCents: 115000, cadence: 'monthly', dueDay: 1, categoryId: await cat('wonen'), confirmed: 1, active: 1, merchantKey: 'name:HUUR' });
  await setSetting(db, 'payday', 24);
  const groceries = await cat('boodschappen');
  const tx = (d: string, cents: number, key: string, h: string, categoryId: number | null = null) => ({ accountId: acc, bookingDate: d, amountCents: cents, currency: 'EUR', descriptionRaw: key, merchantKey: key, categoryId, source: 'camt' as const, dedupeHash: h, needsReview: 0, createdAt: 't' });
  await insertTransactions(db, [
    tx('2026-07-24', 245000, 'iban:NL01', 'a'), tx('2026-08-01', -115000, 'name:HUUR', 'b'), tx('2026-08-10', -6000, 'name:AH', 'c', groceries),
    tx('2026-08-22', 245000, 'iban:NL01', 'd'), tx('2026-09-01', -115000, 'name:HUUR', 'e'), tx('2026-09-05', -4000, 'name:AH', 'f', groceries),
  ]);
  return db;
}

test('linking ties imported rows to their confirmed fixed cost and income', async () => {
  const db = await twoCycles();
  expect(await linkRecurringTransactions(db)).toBe(4);
  const rows = await db.select().from(transactions);
  expect(rows.filter((r) => r.commitmentId != null).map((r) => r.bookingDate)).toEqual(['2026-08-01', '2026-09-01']);
  expect(rows.filter((r) => r.incomeSourceId != null).map((r) => r.bookingDate)).toEqual(['2026-07-24', '2026-08-22']);
  expect(await linkRecurringTransactions(db)).toBe(0);
});

test('cycle inputs come from the tables: salary dates snap the cycle, paid fixed costs, variable spend, balance', async () => {
  const db = await twoCycles();
  await linkRecurringTransactions(db);
  const salary = await listSalaryDates(db);
  expect(salary).toEqual(['2026-08-22', '2026-07-24']);
  // The salary came on Saturday 22 Aug, two days early: the cycle starts then.
  const cycle = cycleFor(24, new Date('2026-09-13T12:00:00+02:00'), salary);
  expect(cycle.start).toBe('2026-08-22');
  const i = await loadCycleInputs(db, cycle);
  expect(i).toMatchObject({ receivedIncomeCents: 245000, variableSpentCents: 4000, balanceNowCents: 181240 });
  expect(i.commitments.map((c) => [c.label, c.categoryKey])).toEqual([['Huur', 'wonen']]);
  const q = cycleQuantities(i);
  expect(q).toMatchObject({ incomeExpectedCents: 245000, fixedDueCents: 115000, fixedRemainingCents: 0 });
});

test('rollover closes the past cycle with a summary once, and keeps one row for the current cycle', async () => {
  const db = await twoCycles();
  await linkRecurringTransactions(db);
  await ensureCurrentCycle(db, cycleFor(24, new Date('2026-08-10T12:00:00+02:00'), ['2026-07-24']), 245000);
  const r = await rolloverCyclesIfNeeded(db, new Date('2026-09-13T12:00:00+02:00'));
  expect(r.closed).toBe(1);
  const [closed] = await listClosedCycles(db, 12);
  expect(closed).toMatchObject({ start: '2026-07-24', end: '2026-08-21' });
  expect(closed.summary).toMatchObject({ income: { receivedCents: 245000 }, fixed: { dueCents: 115000, paidCents: 115000 } });
  expect(closed.summary!.variable.byCategory.find((c) => c.key === 'boodschappen')?.spentCents ?? 6000).toBe(6000);
  expect(await rolloverCyclesIfNeeded(db, new Date('2026-09-13T12:00:00+02:00'))).toEqual({ closed: 0, currentCycleId: r.currentCycleId, linked: 0 });
  expect((await db.select().from(cycles)).map((c) => [c.startDate, c.closed])).toEqual([['2026-07-24', 1], ['2026-08-22', 0]]);
  expect(await db.select().from(referenceBudgets)).toHaveLength(4); // F17 seeded for the default household
});

test('rollover without a payday uses calendar months', async () => {
  const { db } = makeTestDb();
  const r = await rolloverCyclesIfNeeded(db, new Date('2026-09-13T12:00:00+02:00'));
  expect((await db.select().from(cycles)).map((c) => [c.startDate, c.endDate])).toEqual([['2026-09-01', '2026-09-30']]);
  expect(r.closed).toBe(0);
});

// Task 7 (real data): each close writes the budgets' "Jouw mediaan" from the closed cycles' summaries.
test('closing cycles writes each budget\'s median of its closed cycles', async () => {
  const db = await twoCycles();
  const { budgets } = require('@/data/schema');
  const [ah] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'boodschappen'));
  await db.insert(budgets).values({ categoryId: ah.id, limitCents: 48000, createdAt: 't' });
  await ensureCurrentCycle(db, cycleFor(24, new Date('2026-07-10T12:00:00+02:00')), 245000); // 24 Jun – 23 Jul: no groceries
  await ensureCurrentCycle(db, cycleFor(24, new Date('2026-08-10T12:00:00+02:00'), ['2026-07-24']), 245000); // 24 Jul –: € 60
  await rolloverCyclesIfNeeded(db, new Date('2026-09-13T12:00:00+02:00'));
  const [row] = await db.select().from(budgets);
  expect(row.medianCents).toBe(3000); // median of 0 and 6000
});

// Final review: the app opens before a payday exists (calendar cycle), then the salary is confirmed.
test('an open calendar-month row is dropped once there is a payday, so no cycle is summarised twice', async () => {
  const db = await twoCycles();
  await db.delete(require('@/data/schema').settings);
  await rolloverCyclesIfNeeded(db, new Date('2026-09-13T12:00:00+02:00')); // no payday: 1–30 Sep
  await setSetting(db, 'payday', 24);
  await rolloverCyclesIfNeeded(db, new Date('2026-09-14T12:00:00+02:00'));
  await rolloverCyclesIfNeeded(db, new Date('2026-10-02T12:00:00+02:00'));
  const rows = await db.select().from(cycles);
  expect(rows.map((c) => [c.startDate, c.closed])).toEqual([['2026-08-22', 1], ['2026-09-24', 0]]);
});

// Phase 8 Task 7 (§11.8): each close writes that cycle's four health numbers, once.
test('closing a cycle writes its health row', async () => {
  const db = await twoCycles();
  const { healthScores, goals } = require('@/data/schema');
  const { listHealth } = require('@/data/repos/health') as typeof import('@/data/repos/health');
  await db.insert(goals).values({ label: 'Buffer', targetCents: 500000, monthlyContributionCents: 10000, isBuffer: 1, manualBalanceCents: 48400, active: 1, createdAt: 't' });
  await linkRecurringTransactions(db);
  await ensureCurrentCycle(db, cycleFor(24, new Date('2026-08-10T12:00:00+02:00'), ['2026-07-24']), 245000);
  await rolloverCyclesIfNeeded(db, new Date('2026-09-13T12:00:00+02:00'));
  await rolloverCyclesIfNeeded(db, new Date('2026-09-13T12:00:00+02:00'));
  expect(await db.select().from(healthScores)).toHaveLength(1);
  // income 245000, fixed 115000, no transfers to savings, buffer 48400 over (115000 + median variable 0)
  expect(await listHealth(db, 12)).toEqual([{ cycleStart: '2026-07-24', savingsRateBps: 0, bufferMonthsX100: 42, fixedRatioBps: 4694, discretionaryRatioBps: 0 }]);
});
