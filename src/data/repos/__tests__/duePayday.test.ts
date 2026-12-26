import { makeTestDb } from '@/data/__tests__/testDb';
import { accounts, categories, commitments, goals, incomeSources, liabilities, transactions } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { loadDue } from '../payments';
import { setSetting } from '../settings';

// K-12: Due around a payday. Salary 3.000 on the 24th, energy 150 on the 20th, rent 1.000 on the 1st, 200 a month to savings. The rules: engine/incomeDay.ts.
const at = (day: string) => new Date(`${day}T12:00:00+01:00`);

async function household(balanceCents: number) {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await setSetting(db, 'payday', 24);
  const cat = Object.fromEntries((await db.select({ id: categories.id, key: categories.key }).from(categories)).map((c) => [c.key, c.id]));
  const [{ id: accountId }] = await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0000000001', name: 'R', balanceCents, createdAt: 't' }).returning({ id: accounts.id });
  const [{ id: salary }] = await db.insert(incomeSources).values({ label: 'Salaris', amountCents: 300000, cadence: 'monthly', dayOfMonth: 24, isPrimary: 1, confirmed: 1, active: 1 }).returning({ id: incomeSources.id });
  await db.insert(goals).values({ label: 'Buffer', targetCents: 500000, monthlyContributionCents: 20000, isBuffer: 1, active: 1 });
  for (const [label, amountCents, dueDay] of [['Energie', 15000, 20], ['Huur', 100000, 1]] as const) await db.insert(commitments).values({ label, amountCents, cadence: 'monthly', dueDay, categoryId: cat.wonen, confirmed: 1, active: 1 });
  let n = 0;
  const booked = async (bookingDate: string, amountCents: number, o: Partial<typeof transactions.$inferInsert>) => {
    n++;
    await db.insert(transactions).values({ accountId, bookingDate, amountCents, descriptionRaw: 'x', merchantKey: 'name:x', source: 'camt', dedupeHash: `h${n}`, createdAt: 't', ...o });
  };
  const came = (day: string, cents = 300000) => booked(day, cents, { incomeSourceId: salary });
  const moved = (day: string, cents = 20000) => booked(day, -cents, { categoryId: cat.sparen });
  const rows = async (today: string) => Object.fromEntries((await loadDue(db, at(today))).items.map((i) => [i.day, i.leftAfterCents!])) as Record<string, number>;
  return { db, came, moved, booked, rows };
}
const less = (a: Record<string, number>, b: Record<string, number>) => Object.fromEntries(Object.keys(a).map((d) => [d, a[d] - b[d]]));

describe('payday, until the salary is booked (P-2)', () => {
  // Sunday 24 January: 100 left on the account, and the salary is booked on the Monday.
  const waiting = async (today: string, seen: [string, number?][] = [['2026-12-24']]) => {
    const s = await household(10000);
    for (const [day, cents] of seen) await s.came(day, cents);
    return s.rows(today);
  };
  const booked = async (today: string) => {
    const s = await household(310000);
    await s.came('2026-12-24');
    await s.came('2027-01-24');
    return s.rows(today);
  };

  test.each(['2027-01-24', '2027-01-25', '2027-01-29'])('on %s every row is as it will be when it is there', async (today) => {
    expect(await waiting(today)).toEqual(await booked(today));
  });
  test('after five days it no longer counts', async () => {
    expect(new Set(Object.values(less(await booked('2027-01-30'), await waiting('2027-01-30'))))).toEqual(new Set([300000]));
  });
  test.each<[string, [string, number?][]]>([
    ['an income typed by hand, which the bank never shows', []],
    ['one that was last seen 46 days ago', [['2026-12-09']]],
    ['a smaller payment on the day itself: that is what came', [['2026-12-24'], ['2027-01-24', 90000]]],
  ])('it does not count: %s', async (_name, seen) => {
    expect(new Set(Object.values(less(await booked('2027-01-24'), await waiting('2027-01-24', seen))))).toEqual(new Set([300000]));
  });
  test('last seen 45 days ago it does', async () => {
    expect(await waiting('2027-01-24', [['2026-12-10']])).toEqual(await booked('2027-01-24'));
  });
});

// I-1: the salary is on the account, but Kompas does not know yet that it is the salary.
describe('a payment of half a salary or more that belongs to no income', () => {
  const rowsWith = async (today: string, o: { linked?: string; other?: [day: string, cents: number, merchantKey: string] }) => {
    const s = await household(310000);
    await s.came('2026-12-24');
    if (o.linked) await s.came(o.linked);
    if (o.other) await s.booked(o.other[0], o.other[1], { merchantKey: o.other[2] });
    return s.rows(today);
  };
  test.each<[name: string, today: string, day: string, merchantKey: string]>([
    ['a new account number, on the Monday after payday', '2027-01-25', '2027-01-25', 'iban:NL09TEST0000000009'],
    ['four days later still', '2027-01-29', '2027-01-25', 'iban:NL09TEST0000000009'],
    ['a new account number, two days early', '2027-01-24', '2027-01-22', 'iban:NL09TEST0000000009'],
    ['a sync that is not ready: the row has no key and no income yet', '2027-01-25', '2027-01-25', ''],
  ])('%s: the salary does not count twice', async (_name, today, day, merchantKey) => {
    expect(await rowsWith(today, { other: [day, 300000, merchantKey] })).toEqual(await rowsWith(today, { linked: '2027-01-24' }));
  });
  test.each<[name: string, today: string, other: [string, number, string]]>([
    ['a repayment eight days before payday, with the salary ahead', '2027-01-20', ['2027-01-16', 200000, 'iban:NL08TEST0000000008']],
    ['less than half', '2027-01-25', ['2027-01-25', 140000, 'iban:NL08TEST0000000008']],
    ['from an own account', '2027-01-25', ['2027-01-25', 300000, 'transfer:own']],
  ])('%s: the salary is still to come', async (_name, today, other) => {
    const rows = await rowsWith(today, { other });
    expect(Object.keys(rows).length).toBeGreaterThan(1);
    expect(rows['2027-02-01']).toBe((await rowsWith(today, {}))['2027-02-01']);
  });
});

describe('a salary of the week before Christmas, and the savings moved with it (P-3)', () => {
  const december = async (today: string, moves: [string, number?][], salary = '2026-12-16') => {
    const s = await household(500000);
    await s.came('2026-11-24');
    await s.came(salary);
    await s.moved('2026-11-25');
    for (const [day, cents] of moves) await s.moved(day, cents);
    return s.rows(today);
  };
  test('before payday: the amount that is asked on it has been moved already', async () => {
    expect(less(await december('2026-12-18', [['2026-12-17']]), await december('2026-12-18', []))).toEqual({ '2026-12-20': 0, '2027-01-01': 20000, '2027-01-20': 20000, '2027-02-01': 20000 });
  });
  test('after it: it is not asked for again, only what is left of it', async () => {
    const none = await december('2026-12-26', []);
    expect(new Set(Object.values(less(await december('2026-12-26', [['2026-12-17']]), none)))).toEqual(new Set([20000]));
    expect(new Set(Object.values(less(await december('2026-12-26', [['2026-12-17', 15000]]), none)))).toEqual(new Set([15000]));
  });
  test('a salary on its day: what was moved a week before it was for the period before', async () => {
    expect(new Set(Object.values(less(await december('2026-12-26', [['2026-12-17']], '2026-12-24'), await december('2026-12-26', [], '2026-12-24'))))).toEqual(new Set([0]));
  });
});

// P-7: a loan with a known balance ends when it is paid, so the next period has more per day.
test.each([[10000, 0], [15000, 5000], [30000, 10000]])('a loan of %d a period of 100 is paid from: the next one takes %d', async (balance, next) => {
  const lent = await household(500000);
  await lent.db.insert(liabilities).values({ label: 'Lening', provider: 'other', openingBalanceCents: 50000, currentBalanceCents: balance, instalmentCents: 10000, dueDay: 21, balanceSource: 'owner', updatedAt: 't' });
  const plain = await household(500000);
  for (const s of [lent, plain]) await s.came('2026-12-24');
  // 10 January: the instalment of the 21st is this period's. The row of 1 February lies eight days into the next one of 31 days, which has 1.650 for daily life without a loan.
  const { q } = await loadDue(lent.db, at('2027-01-10')), { q: free } = await loadDue(plain.db, at('2027-01-10'));
  const spentLess = 8 * (Math.round(165000 / 31) - Math.round((165000 - next) / 31));
  const now = 14 * (free.perDayCents - q.perDayCents);
  expect((await lent.rows('2027-01-10'))['2027-02-01'] - (await plain.rows('2027-01-10'))['2027-02-01']).toBe(now + spentLess - 10000);
});
