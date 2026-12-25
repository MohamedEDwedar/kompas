import { makeTestDb } from '@/data/__tests__/testDb';
import { savingsMovedMany } from '@/data/repos/cycleBatch';
import { currentCycle, savingsMoved } from '@/data/repos/engineInputs';
import { explainFigures, moneyTotals } from '@/data/repos/money';
import { loadDue } from '@/data/repos/payments';
import { setSetting } from '@/data/repos/settings';
import { todayCounts } from '@/data/repos/today';
import { accounts, bankConnections, categories, commitments, goals, incomeSources, transactions } from '@/data/schema';
import { seedTaxonomy } from '@/data/seed';
import { resolvePeriod, THIS_PERIOD } from '@/engine/period';
import { buildAlertContext } from '../context';
import { runRules } from '../rules';

// Known problems, part two, K-3, K-4 and K-10. Payday the 24th, today Saturday 26 December: the period began on the 24th.
const NOW = new Date('2026-12-26T11:00:00Z');
const SAVINGS = 'NL00TEST0000000099', UNKNOWN = 'NL00TEST0000000055';
const IMPORTED = 'NL00TEST0000000077', COUNTED = 'NL00TEST0000000066', HOUSEHOLD = 'NL00TEST0000000044';

async function household() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await setSetting(db, 'payday', 24);
  const cat = Object.fromEntries((await db.select({ id: categories.id, key: categories.key }).from(categories)).map((c) => [c.key, c.id]));
  const [{ id: accountId }] = await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0000000001', name: 'R', balanceCents: 300000, createdAt: 't' }).returning({ id: accounts.id });
  await db.insert(accounts).values({ provider: 'x', iban: SAVINGS, name: 'S', role: 'savings', inBudget: 0, createdAt: 't' });
  await db.insert(bankConnections).values({ id: 1, aspspName: 'ABN AMRO', sessionIdRef: 'a', validUntil: '2027-12-12T00:00:00.000Z', createdAt: 't' });
  await db.insert(accounts).values([
    { provider: 'camt', iban: IMPORTED, name: 'Statement, does not count', inBudget: 0, createdAt: 't' },
    { provider: 'camt', iban: COUNTED, name: 'Statement, counts', inBudget: 1, balanceCents: 0, createdAt: 't' },
    { provider: 'enablebanking', iban: HOUSEHOLD, name: 'Household, does not count', inBudget: 0, connectionId: 1, createdAt: 't' },
  ]);
  const [{ id: salary }] = await db.insert(incomeSources).values({ label: 'Salaris', amountCents: 300000, cadence: 'monthly', dayOfMonth: 24, isPrimary: 1, confirmed: 1, active: 1 }).returning({ id: incomeSources.id });
  await db.insert(goals).values({ label: 'Buffer', targetCents: 500000, monthlyContributionCents: 20000, isBuffer: 1, active: 1 });
  await db.insert(commitments).values({ label: 'Huur', amountCents: 100000, cadence: 'monthly', dueDay: 24, categoryId: cat.wonen, confirmed: 1, active: 1 });
  let n = 0;
  const row = async (bookingDate: string, amountCents: number, o: { income?: boolean; iban?: string; category?: string; cost?: number } = {}) => {
    n++;
    await db.insert(transactions).values({ accountId, bookingDate, amountCents, descriptionRaw: 'x', merchantKey: 'name:x', counterpartyIban: o.iban ?? null, categoryId: o.category ? cat[o.category] : null, incomeSourceId: o.income ? salary : null, commitmentId: o.cost ?? null, source: 'camt', dedupeHash: `h${n}`, createdAt: 't' });
  };
  const kinds = async (now = NOW) => runRules(await buildAlertContext(db, now, { newTransactionIds: [] })).map((d) => d.kind);
  return { db, cat, row, kinds };
}

describe('the notice that the salary is missing (K-3)', () => {
  test.each([
    ['2026-12-24', false], ['2026-12-21', false], ['2026-12-20', false], ['2026-12-18', false], ['2026-12-14', false], // before Christmas it comes early
    ['2026-12-13', true], ['2026-11-24', true], // eleven days early is the one before
  ])('the salary booked on %s: missing is %s', async (day, missing) => {
    const s = await household();
    await s.row(day, 300000, { income: true });
    expect((await s.kinds()).includes('income_missing')).toBe(missing);
  });

  test('a small payment of the employer is no salary', async () => {
    const s = await household();
    await s.row('2026-12-18', 4500, { income: true });
    expect(await s.kinds()).toContain('income_missing');
  });
});

describe('moved to savings is one thing everywhere: a savings account of the owner, or the category Savings (K-4)', () => {
  const later = new Date('2026-12-28T11:00:00Z'); // from the fourth day on it asks
  const everywhere = async ({ db, kinds }: Awaited<ReturnType<typeof household>>) => {
    const { cycle } = await currentCycle(db, later);
    const p = resolvePeriod(THIS_PERIOD, { payday: 24, today: '2026-12-28', firstBooking: '2026-11-24' });
    const due = (await loadDue(db, later)).items[0];
    return {
      moved: [await savingsMoved(db, cycle), (await savingsMovedMany(db, [cycle]))[0], (await todayCounts(db, cycle)).savingsMovedCents, (await moneyTotals(db, p)).now.savedCents, (await explainFigures(db, p)).figures.savedCents],
      notice: (await kinds(later)).includes('savings_not_moved'), out: (await moneyTotals(db, p)).now.outCents, due: due.leftAfterCents,
    };
  };

  test.each<[string, { iban?: string; category?: string }, number]>([
    ['to a savings account that Kompas knows', { iban: SAVINGS, category: 'overboeking' }, 20000],
    ['filed under Savings, to an account it does not know', { iban: UNKNOWN, category: 'sparen' }, 20000],
    ['filed under Savings, without an account number', { category: 'sparen' }, 20000],
    ['both: once', { iban: SAVINGS, category: 'sparen' }, 20000],
    // K-10: a savings statement that is imported has no kind of its own; taking it out of the budget is how the owner says what it is.
    ['to an imported account that does not count', { iban: IMPORTED, category: 'overboeking' }, 20000],
    ['to an imported account that counts', { iban: COUNTED, category: 'overboeking' }, 0],
    ['to a connected account that does not count', { iban: HOUSEHOLD, category: 'overboeking' }, 0],
    ['neither', { iban: UNKNOWN, category: 'overboeking' }, 0],
  ])('%s', async (_name, o, cents) => {
    const s = await household();
    await s.row('2026-12-24', 300000, { income: true });
    const before = await everywhere(s);
    expect(before).toMatchObject({ moved: [0, 0, 0, 0, 0], notice: true, out: 0 });
    await s.row('2026-12-25', -20000, o);
    const after = await everywhere(s);
    expect(after).toEqual({ moved: Array(5).fill(cents), notice: cents === 0, out: 0, due: before.due! + cents }); // the balance here stands still
  });

  // "Mark as fixed cost" keeps the category: Due lists that payment itself, so it is no part of what was asked.
  test.each([{ category: 'sparen' }, { iban: SAVINGS, category: 'sparen' }])('a fixed cost is not moved to savings: %j', async (o) => {
    const s = await household();
    await s.row('2026-12-24', 300000, { income: true });
    const [{ id: cost }] = await s.db.insert(commitments).values({ label: 'Child', amountCents: 20000, cadence: 'monthly', dueDay: 25, categoryId: s.cat.sparen, confirmed: 1, active: 1 }).returning({ id: commitments.id });
    await s.row('2026-12-25', -20000, { ...o, cost });
    expect(await everywhere(s)).toMatchObject({ moved: [0, 0, 0, 0, 0], notice: true });
  });

  test('money that comes back from savings is not moved', async () => {
    const s = await household();
    await s.row('2026-12-24', 300000, { income: true });
    await s.row('2026-12-25', 20000, { iban: UNKNOWN, category: 'sparen' });
    expect((await everywhere(s)).moved).toEqual([0, 0, 0, 0, 0]);
  });
});
