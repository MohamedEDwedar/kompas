import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { accounts, categories, liabilities, transactions } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { loadDue } from '../payments';
import { listLiabilities, updateLiabilitiesFromInstalments } from '../liabilities';
import { nextInstalmentOf } from '@/hooks/useLiabilities';
import { buildAlertContext } from '@/services/alerts/context';

// C6 M-4, on real rows: a credit card that takes 100 on the 20th, learned from its debits. The balance of the account is what the bank says on that day, so Due says the
// same on the last row whether the debit came a day early, on its day or some days late.
const at = (day: string) => new Date(`${day}T12:00:00+01:00`);

async function card(debits: string[], balanceCents: number) {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const [{ id: categoryId }] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'openstaand'));
  const [{ id: accountId }] = await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0000000001', name: 'R', balanceCents, createdAt: 't' }).returning({ id: accounts.id });
  const ids: number[] = [];
  for (const [n, day] of debits.entries()) ids.push((await db.insert(transactions).values({ accountId, bookingDate: day, amountCents: -10000, descriptionRaw: 'ICS', displayName: 'ICS', merchantKey: 'name:ICS', categoryId, source: 'camt', dedupeHash: `h${n}`, createdAt: 't' }).returning({ id: transactions.id }))[0].id);
  await updateLiabilitiesFromInstalments(db, ids, at('2026-10-21'));
  await db.update(liabilities).set({ dueDay: 20 });
  const last = async (day: string) => { const { items } = await loadDue(db, at(day)); return [items.map((i) => i.day), items[items.length - 1].leftAfterCents] as const; };
  return { db, last };
}
const BEFORE = ['2026-09-20', '2026-10-20'];

test.each<[name: string, today: string, debits: string[], balance: number]>([
  ['the day before, not debited', '2026-11-19', BEFORE, 100000],
  ['debited on the day before', '2026-11-19', [...BEFORE, '2026-11-19'], 90000],
  ['three days late, not debited', '2026-11-23', BEFORE, 100000],
  ['debited three days late', '2026-11-23', [...BEFORE, '2026-11-23'], 90000],
])('%s: the same is left after the next ones', async (_name, today, debits, balance) => {
  const [days, left] = await (await card(debits, balance)).last(today);
  const next = days.filter((d) => d > '2026-11-20');
  expect(next).toEqual(today === '2026-11-19' ? ['2026-12-20'] : ['2026-12-20', '2027-01-20']); // 60 days
  expect(left).toBe(90000 - next.length * 10000);
});

test('Outstanding and the notice: debited a day early, the next instalment is that of the month after', async () => {
  const next = async (debits: string[], day: string) => {
    const { db } = await card(debits, 0);
    const shown = nextInstalmentOf((await listLiabilities(db, at(day)))[0], at(day)).date;
    expect((await buildAlertContext(db, at(day), { newTransactionIds: [] })).liabilities[0].nextInstalment!.date).toBe(shown);
    return shown;
  };
  expect(await next(BEFORE, '2026-11-19')).toBe('2026-11-20');
  expect(await next([...BEFORE, '2026-11-19'], '2026-11-19')).toBe('2026-12-20');
  expect(await next([...BEFORE, '2026-11-20'], '2026-11-20')).toBe('2026-12-20');
});
