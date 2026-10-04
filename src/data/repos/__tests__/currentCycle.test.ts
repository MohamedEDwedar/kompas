import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { accounts, incomeSources, transactions } from '@/data/schema';
import { setSetting } from '@/data/repos/settings';
import { currentCycle } from '@/data/repos/engineInputs';
import { loadAnalyticsInput } from '@/data/repos/analytics';

// Q2: one current cycle for every screen: the payday plus the salary's real credit dates.
const NOW = new Date('2026-10-10T12:00:00+02:00');

async function setup(payday: number | null) {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  if (payday != null) await setSetting(db, 'payday', payday);
  const [{ id: src }] = await db.insert(incomeSources).values({ label: 'Salaris', amountCents: 300000, cadence: 'monthly', dayOfMonth: 25, isPrimary: 1, confirmed: 1, active: 1 }).returning({ id: incomeSources.id });
  const [{ id: acc }] = await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0000000001', name: 'R', balanceCents: 0, createdAt: 't' }).returning({ id: accounts.id });
  // The salary of 25 Sep arrived on 22 Sep and the one of 25 Oct is not in yet; August's came on 22 Aug.
  for (const [i, d] of ['2026-08-22', '2026-09-22'].entries())
    await db.insert(transactions).values({ accountId: acc, bookingDate: d, amountCents: 300000, descriptionRaw: 's', merchantKey: 'name:s', incomeSourceId: src, source: 'camt', dedupeHash: `s${i}`, createdAt: 't' });
  return db;
}

test('currentCycle snaps to the early salary date', async () => {
  const db = await setup(25);
  const r = await currentCycle(db, NOW);
  expect(r.cycle.start).toBe('2026-09-22');
  expect(r.payday).toBe(25);
});

test('currentCycle without a payday is the calendar month, whatever the hooks do', async () => {
  const db = await setup(null);
  const r = await currentCycle(db, NOW);
  expect(r.cycle).toMatchObject({ start: '2026-10-01', source: 'calendar' });
});

test('the analytics history snaps its earlier cycles to the same salary dates', async () => {
  const db = await setup(25);
  const { cycle, payday, salaryDates } = await currentCycle(db, NOW);
  const input = await loadAnalyticsInput(db, cycle, payday, salaryDates);
  expect(input.cycles.at(-1)!.start).toBe('2026-09-22');
  expect(input.cycles.at(-2)!.start).toBe('2026-08-22');
  // and with the dates left out it reads them itself
  expect((await loadAnalyticsInput(db, cycle, payday)).cycles.at(-2)!.start).toBe('2026-08-22');
});
