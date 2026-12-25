import { makeTestDb } from '@/data/__tests__/testDb';
import { accounts, incomeSources, transactions } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { currentCycle, listSalaryDates } from '../engineInputs';
import { setSetting } from '../settings';
import { salaryDates } from '../today';

// C7 M-f, as its C-22: the employer pays other things too, an expense claim or a bonus. Only a payment of at least half of the salary's amount is the salary.
async function run(...credits: [string, number][]) {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await setSetting(db, 'payday', 24);
  const [{ id: accountId }] = await db.insert(accounts).values({ provider: 'camt', name: 'R', createdAt: 't' }).returning({ id: accounts.id });
  const [{ id: incomeSourceId }] = await db.insert(incomeSources).values({ label: 'Salaris', amountCents: 300000, cadence: 'monthly', dayOfMonth: 24, isPrimary: 1, confirmed: 1, active: 1 }).returning({ id: incomeSources.id });
  for (const [i, [bookingDate, amountCents]] of credits.entries()) await db.insert(transactions).values({ accountId, bookingDate, amountCents, descriptionRaw: 'x', merchantKey: 'name:x', incomeSourceId, source: 'camt', dedupeHash: `h${i}`, createdAt: 't' });
  return { db, period: async (day: string) => { const { cycle } = await currentCycle(db, new Date(`${day}T12:00:00+02:00`)); return [cycle.start, cycle.end]; } };
}

test('a small payment of the employer two days before payday starts no period', async () => {
  const s = await run(['2026-10-22', 4500]);
  expect(await s.period('2026-10-22')).toEqual(['2026-09-24', '2026-10-23']);
  expect(await s.period('2026-10-24')).toEqual(['2026-10-24', '2026-11-23']);
});

test('the salary does, from half of its amount on, with a small payment beside it too', async () => {
  expect(await (await run(['2026-10-22', 150000])).period('2026-10-22')).toEqual(['2026-10-22', '2026-11-23']);
  expect(await (await run(['2026-10-22', 149999])).period('2026-10-22')).toEqual(['2026-09-24', '2026-10-23']);
  expect(await (await run(['2026-10-21', 4500], ['2026-10-22', 300000])).period('2026-10-23')).toEqual(['2026-10-22', '2026-11-23']);
});

test("Today's own read of the salary dates takes the same ones", async () => {
  const { db } = await run(['2026-08-24', 300000], ['2026-09-10', 4500], ['2026-09-22', 200000], ['2026-09-23', -300000]);
  expect(await listSalaryDates(db)).toEqual(['2026-09-22', '2026-08-24']);
  expect(await salaryDates(db)).toEqual(['2026-09-22', '2026-08-24']);
});
