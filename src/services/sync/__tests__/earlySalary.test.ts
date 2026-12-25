import { asc, eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { categoryIdByKey } from '@/data/repos/categories';
import { currentCycle, loadCycleInputs } from '@/data/repos/engineInputs';
import { setSetting } from '@/data/repos/settings';
import { cycles, incomeSources } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { cycleQuantities } from '@/engine/budget';
import { freezeClock, NOW } from '@/test-utils/mailFixture';
import { backfillHealth } from '../healthBackfill';
import { rolloverCyclesIfNeeded } from '../rollover';

// Payday the 1st, and 1 Nov 2026 is a Sunday: the salary of November came on Friday 30 October.
// The cap: what these tests are about never ended, and would hang the job instead of failing it.
let mockPeriods = 0;
jest.mock('@/engine/cycle', () => {
  const real = jest.requireActual<typeof import('@/engine/cycle')>('@/engine/cycle');
  const capped: typeof real.cycleContaining = (...a) => {
    if (++mockPeriods > 500) throw new Error('more than 500 periods');
    return real.cycleContaining(...a);
  };
  return { ...real, cycleContaining: capped };
});
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async () => null }));
freezeClock(); // 20 Nov 2026
beforeEach(() => { mockPeriods = 0; });

async function paidEarly() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR', balanceCents: 100000, balanceAsOf: '2026-11-19' });
  const [inc] = await db.insert(incomeSources).values({ label: 'Salaris', amountCents: 300000, cadence: 'monthly', dayOfMonth: 1, isPrimary: 1, confirmed: 1, active: 1, merchantKey: 'iban:NL01' }).returning({ id: incomeSources.id });
  const groceries = await categoryIdByKey(db, 'boodschappen');
  const row = (bookingDate: string, amountCents: number, n: string) => ({
    accountId, bookingDate, amountCents, currency: 'EUR', descriptionRaw: n, merchantKey: amountCents > 0 ? 'iban:NL01' : 'name:AH', source: 'camt' as const, dedupeHash: n, needsReview: 0, createdAt: 't',
    incomeSourceId: amountCents > 0 ? inc.id : null, categoryId: amountCents > 0 ? null : groceries,
  });
  await insertTransactions(db, [
    row('2026-08-15', -1000, 'g8'), row('2026-09-01', 300000, 's9'), row('2026-09-12', -2000, 'g9'), row('2026-10-01', 300000, 's10'),
    row('2026-10-12', -3000, 'g10'), row('2026-10-30', 300000, 's11'), row('2026-11-12', -4000, 'g11'),
  ]);
  await setSetting(db, 'payday', 1);
  const stored = async () => (await db.select().from(cycles).orderBy(asc(cycles.startDate))).map((c) => [c.startDate, c.endDate, c.closed]);
  return { db, stored };
}

test('the health of past periods: the run ends, and every full period has its row', async () => {
  const { db, stored } = await paidEarly();
  expect(await backfillHealth(db, NOW)).toEqual({ filled: 2 });
  expect(await stored()).toEqual([['2026-09-01', '2026-09-30', 1], ['2026-10-01', '2026-10-29', 1]]);
  expect(await backfillHealth(db, NOW)).toEqual({ filled: 0 });
});

test('the open period holds the salary that started it and what was spent since', async () => {
  const { db } = await paidEarly();
  const { cycle } = await currentCycle(db, NOW);
  expect(cycle).toMatchObject({ start: '2026-10-30', end: '2026-11-30', days: 32, left: 11 });
  expect(cycleQuantities(await loadCycleInputs(db, cycle))).toMatchObject({ incomeReceivedCents: 300000, incomeExpectedCents: 300000, variableSpentCents: 4000, safeCents: 296000 });
});

test('a row of 0 days that an earlier version stored gets its real end, and closes only then', async () => {
  const { db, stored } = await paidEarly();
  await db.insert(cycles).values({ startDate: '2026-10-30', endDate: '2026-10-29', expectedIncomeCents: 0, closed: 0 });
  await rolloverCyclesIfNeeded(db, NOW);
  expect(await stored()).toEqual([['2026-10-30', '2026-11-30', 0]]);
  await rolloverCyclesIfNeeded(db, new Date('2026-12-02T12:00:00+01:00'));
  expect(await stored()).toEqual([['2026-10-30', '2026-11-30', 1], ['2026-12-01', '2026-12-31', 0]]);
  expect((await db.select().from(cycles).where(eq(cycles.startDate, '2026-10-30')))[0].summaryJson).toContain('"end":"2026-11-30"');
});
