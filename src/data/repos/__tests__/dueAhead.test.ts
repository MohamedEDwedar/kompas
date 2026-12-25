import { makeTestDb } from '@/data/__tests__/testDb';
import { accounts, categories, commitments, incomeSources, liabilities, liabilityPurchases, transactions } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { loadDue } from '../payments';
import { setSetting } from '../settings';

// C7 C-13 and C-17, for Due: an income that came early is in the balance and does not count on its payday again, and every later period has its own amount per day.
const at = (day: string) => new Date(`${day}T12:00:00+02:00`);
type Cost = Partial<typeof commitments.$inferInsert>;

/** 2.000 on the account, a salary of 3.000 on the 24th, rent 1.000 on the 1st. */
async function household(o: { payday?: number | null; salary?: Partial<typeof incomeSources.$inferInsert> } = {}) {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  if (o.payday !== null) await setSetting(db, 'payday', o.payday ?? 24);
  const cat = Object.fromEntries((await db.select({ id: categories.id, key: categories.key }).from(categories)).map((c) => [c.key, c.id]));
  const [{ id: accountId }] = await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0000000001', name: 'R', balanceCents: 200000, createdAt: 't' }).returning({ id: accounts.id });
  const income = async (label: string, amountCents: number, x: Partial<typeof incomeSources.$inferInsert> = {}) =>
    (await db.insert(incomeSources).values({ label, amountCents, cadence: 'monthly', dayOfMonth: 24, isPrimary: 0, confirmed: 1, active: 1, ...x }).returning({ id: incomeSources.id }))[0].id;
  const cost = (label: string, amountCents: number, dueDay: number, x: Cost = {}) => db.insert(commitments).values({ label, amountCents, cadence: 'monthly', dueDay, categoryId: cat.wonen, confirmed: 1, active: 1, ...x });
  const salary = await income('Salaris', 300000, { isPrimary: 1, ...o.salary });
  await cost('Huur', 100000, 1);
  let n = 0;
  const came = async (bookingDate: string, amountCents: number, incomeSourceId = salary) => {
    n++;
    await db.insert(transactions).values({ accountId, bookingDate, amountCents, descriptionRaw: 'x', merchantKey: 'name:x', incomeSourceId, source: 'camt', dedupeHash: `h${n}`, createdAt: 't' });
  };
  const left = async (today: string) => {
    const r = await loadDue(db, at(today));
    return { start: r.cycle.start, perDay: r.q.perDayCents, rows: Object.fromEntries(r.items.map((i) => [i.day, i.leftAfterCents])) as Record<string, number> };
  };
  return { db, income, cost, came, left };
}
/** What a day of a period of `days` has when the salary pays the rent and nothing else. */
const pace = (days: number, otherCents = 0) => Math.round((200000 - otherCents) / days);

describe('an income that came early (C-13)', () => {
  test.each([['2026-09-14', 'ten days early: in the balance', 0], ['2026-09-20', 'four days early', 0], ['2026-09-13', 'eleven days: not that payday\'s', 300000]])('booked on %s, %s', async (day, _name, counted) => {
    const s = await household();
    await s.came(day, 300000);
    const { start, perDay, rows } = await s.left('2026-09-20');
    expect(start).toBe('2026-08-24'); // only up to three days early starts the period
    expect(rows['2026-10-01']).toBe(200000 + counted - 100000 - 4 * perDay - 7 * pace(30));
    expect(rows['2026-11-01']).toBe(200000 + counted + 300000 - 200000 - 4 * perDay - 30 * pace(30) - 8 * pace(31)); // the payday after it is still to come
  });

  test.each([[150000, 0], [149999, 300000]])('a payment of %d is that salary from half of its amount on (C-22)', async (cents, counted) => {
    const s = await household();
    await s.came('2026-09-18', cents);
    const { perDay, rows } = await s.left('2026-09-20');
    expect(rows['2026-10-01']).toBe(200000 + counted - 100000 - 4 * perDay - 7 * pace(30));
  });

  test('every income, not only the salary: one of the month, and one of every four weeks', async () => {
    const s = await household();
    const monthly = await s.income('Toeslag', 10000, { dayOfMonth: 28 });
    const weeks = await s.income('Bijbaan', 40000, { cadence: 'fourweekly', anchorDate: '2026-09-25', dayOfMonth: null });
    const before = (await s.left('2026-09-20')).rows;
    await s.came('2026-09-19', 10000, monthly);
    await s.came('2026-09-18', 40000, weeks);
    const after = (await s.left('2026-09-20')).rows;
    expect(Object.keys(before)).toEqual(['2026-10-01', '2026-11-01']);
    for (const day of Object.keys(before)) expect([day, after[day] - before[day]]).toEqual([day, -50000]); // the next ones, 23 and 28 October, stay
  });

  test('without a payday: the salary of the 2nd that came on 28 August', async () => {
    const s = await household({ payday: null, salary: { dayOfMonth: 2 } });
    await s.came('2026-08-28', 300000);
    const { perDay, rows } = await s.left('2026-08-30');
    expect(rows['2026-10-01']).toBe(200000 - 200000 - 2 * perDay - 30 * pace(30));
  });
});

describe('a later period goes at its own pace (C-17)', () => {
  // Today 10 October, in the period up to the 23rd (14 days left). The row of 1 November lies 8 days into the next one of 31 days.
  const nov = async (s: Awaited<ReturnType<typeof household>>, paidCents = 100000) => {
    const { perDay, rows } = await s.left('2026-10-10');
    return { perDay, spentLater: 200000 + 300000 - paidCents - 14 * perDay - rows['2026-11-01'] };
  };

  test('a contract that ends in this period is not in the next', async () => {
    const s = await household();
    await s.cost('Sportschool', 31000, 5, { endDate: '2026-10-20' });
    const r = await nov(s);
    expect(r.perDay).toBe(Math.round((300000 - 131000) / 14));
    expect(r.spentLater).toBe(8 * pace(31));
  });
  test('one that starts in the next is', async () => {
    const s = await household();
    await s.cost('Glasvezel', 31000, 20, { startDate: '2026-11-01' });
    expect((await nov(s)).spentLater).toBe(8 * pace(31, 31000));
  });
  test('an instalment of the next period comes off that one', async () => {
    const s = await household();
    const [{ id }] = await s.db.insert(liabilities).values({ label: 'Klarna', provider: 'klarna', openingBalanceCents: 62000, currentBalanceCents: 62000, updatedAt: 't' }).returning({ id: liabilities.id });
    await s.db.insert(liabilityPurchases).values({ liabilityId: id, merchant: 'Zalando', amountCents: 62000, plan: 'pay_later_30', firstDue: '2026-11-05', instalments: 1, remainingCents: 62000, source: 'mail', createdAt: 't' });
    expect((await nov(s)).spentLater).toBe(8 * pace(31, 62000));
  });
  test('a yearly bill of the next period that was not set aside for long enough comes off that one', async () => {
    const s = await household();
    await s.cost('Gemeente', 120000, 5, { cadence: 'yearly', dueMonth: 11, reserveSince: '2026-10-01' });
    const r = await nov(s);
    expect(r.perDay).toBe(Math.round((300000 - 100000 - 10000) / 14)); // this one only sets aside
    expect(r.spentLater).toBe(8 * pace(31, 10000 + 100000)); // two times 100 is there by then
  });
  test('more to pay than comes in: nothing per day, never less', async () => {
    const s = await household();
    await s.cost('Tandarts', 250000, 20, { startDate: '2026-11-01' });
    expect((await nov(s)).spentLater).toBe(0);
  });
  test('two later periods, each at its own', async () => {
    const s = await household();
    await s.cost('Cursus', 31000, 20, { startDate: '2026-11-01', endDate: '2026-11-30' });
    const { perDay, rows } = await s.left('2026-10-10');
    expect(rows['2026-12-01']).toBe(200000 + 600000 - 231000 - 14 * perDay - 31 * pace(31, 31000) - 7 * pace(30));
  });
});
