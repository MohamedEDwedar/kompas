import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { insertReceipt } from '@/data/repos/receipts';
import { receiptItems } from '@/data/schema';
import { accounts, budgets, categories, commitments, cycles, goals, healthScores, transactions } from '@/data/schema';
import { setSetting } from '@/data/repos/settings';
import { listBudgetsWithSpend } from '@/data/repos/budgets';
import { categoryActualsMany } from '@/data/repos/cycleBatch';
import { fixedDueAndPaid, listCommitmentDetails, listCommitments, paidDatesInCycle, fixedViewOf } from '@/data/repos/commitments';
import { getBalance7, getCategorySeries, getDonut, getHealthSeries, getVariableTrend } from '@/data/repos/analytics';
import { cycleFor } from '@/engine/cycle';
import { cycleQuantities, dueDate } from '@/engine/budget';
import { loadCycleInputs } from '@/data/repos/engineInputs';
import { loadToday } from '../useToday';
import { buildFixed } from '../useFixed';
import { buildPlanHub } from '../usePlan';
import { DEMO_NOW } from '@/lib/clock';

const NOW = new Date('2026-10-10T12:00:00+02:00'); // cycle 24 Sep – 23 Oct
const cycle = cycleFor(24, NOW);

async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  await setSetting(db, 'payday', 24);
  const cat = Object.fromEntries((await db.select({ id: categories.id, key: categories.key }).from(categories)).map((c) => [c.key, c.id]));
  const [{ id: acc }] = await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0000000001', name: 'Rekening', balanceCents: 100000, createdAt: 't' }).returning({ id: accounts.id });
  let n = 0;
  const tx = async (date: string, cents: number, key: string, extra: Partial<typeof transactions.$inferInsert> = {}) => {
    n++;
    await db.insert(transactions).values({ accountId: acc, bookingDate: date, amountCents: cents, descriptionRaw: `t${n}`, merchantKey: `name:t${n}`, categoryId: cat[key], source: 'camt', dedupeHash: `h${n}`, createdAt: 't', ...extra });
  };
  const commitment = async (label: string, cents: number, cadence: 'monthly' | 'quarterly' | 'yearly', day: number, key: string, o: Partial<typeof commitments.$inferInsert> = {}) =>
    (await db.insert(commitments).values({ label, amountCents: cents, cadence, dueDay: day, categoryId: cat[key], confirmed: 1, ...o }).returning({ id: commitments.id }))[0].id;
  return { db, cat, tx, commitment };
}

describe('C3: Fixed and What-if agree with the engine', () => {
  test('a yearly cost counts only in its own cycle, an unconfirmed one never, a credit does not pay', async () => {
    const { db, tx, commitment } = await setup();
    const rent = await commitment('Huur', 100000, 'monthly', 1, 'wonen');
    await commitment('Verzekering', 120000, 'yearly', 15, 'verzekeringen', { dueMonth: 3 }); // March: not this cycle
    await commitment('Candidate', 5000, 'monthly', 5, 'abonnementen', { confirmed: 0 });
    const gym = await commitment('Sport', 3000, 'monthly', 12, 'abonnementen');
    await tx('2026-10-01', -100000, 'wonen', { commitmentId: rent });
    await tx('2026-10-02', 3000, 'abonnementen', { commitmentId: gym }); // a refund, not a payment
    const r = await fixedDueAndPaid(db, cycle);
    expect(r.paidCents).toBe(100000);
    expect(r.dueCents).toBe(3000);
    expect(r.next).toEqual({ label: 'Sport', date: '2026-10-12', amountCents: 3000 });
  });
});

describe('C2: the Fixed status comes from the debit and the engine due day', () => {
  test('paid only with a linked debit; an unpaid cost whose day passed reads expected, never "null"', async () => {
    const { db, tx, commitment } = await setup();
    const paid = await commitment('Huur', 100000, 'monthly', 5, 'wonen');
    const unpaid = await commitment('Internet', 4000, 'monthly', 2, 'abonnementen'); // day 2 passed on 10 Oct, no debit
    await tx('2026-10-06', -100000, 'wonen', { commitmentId: paid });
    const inputs = await loadCycleInputs(db, cycle);
    const details = await listCommitmentDetails(db);
    const paidDays = await paidDatesInCycle(db, cycle);
    const dueDays = Object.fromEntries(details.map((c) => [c.id, dueDate(inputs.commitments.find((x) => x.id === c.id)!, cycle)]));
    const m = buildFixed({ now: NOW, lang: 'en', demo: false, payday: 24, commitments: details, due: fixedViewOf(cycleQuantities(inputs)), paidDays, dueDays });
    const status = Object.fromEntries(m.groups.flatMap((g) => g.rows).map((r) => [r.id, r.status.text]));
    expect(status[paid]).toMatch(/paid/i);
    expect(status[paid]).toContain('6'); // the debit's day, not the due day 5
    expect(status[unpaid]).toMatch(/expected/i);
    expect(status[unpaid]).not.toMatch(/paid|null/i);
    expect(status[unpaid]).toContain('2 Oct'); // the engine's due date in this cycle: overdue, not paid
  });
});

describe('C15: refunds reduce a category\'s spend everywhere', () => {
  test('the budget bar, the closed-cycle actuals and the headline agree', async () => {
    const { db, cat, tx } = await setup();
    await db.insert(budgets).values({ categoryId: cat.kleding, limitCents: 20000, createdAt: 't' });
    await tx('2026-10-01', -8000, 'kleding');
    await tx('2026-10-03', 3000, 'kleding'); // refund
    const bar = (await listBudgetsWithSpend(db, cycle.start, cycle.end)).find((b) => b.key === 'kleding')!;
    expect(bar.spentCents).toBe(5000);
    expect((await categoryActualsMany(db, [cycle]))[0].find((a) => a.categoryKey === 'kleding')!.spentCents).toBe(5000);
    expect(cycleQuantities(await loadCycleInputs(db, cycle)).variableSpentCents).toBe(5000);
  });
});

describe('A1: real analytics reads', () => {
  test('category series and variable trend: 12 cycles, hidden while nothing precedes the current cycle', async () => {
    const { db, tx } = await setup();
    await tx('2026-10-01', -4000, 'boodschappen');
    expect(await getCategorySeries(db, 'boodschappen', false, cycle)).toEqual([]);
    expect((await getVariableTrend(db, cycle, false)).variable12).toEqual([]);
    await tx('2026-09-05', -25000, 'boodschappen'); // previous cycle
    await tx('2025-12-30', -10000, 'boodschappen'); // 9 cycles back (24 Dec – 23 Jan)
    const s = await getCategorySeries(db, 'boodschappen', false, cycle);
    expect(s).toHaveLength(12);
    expect(s[11]).toBe(40);
    expect(s[10]).toBe(250);
    expect(s[2]).toBe(100);
    const t = await getVariableTrend(db, cycle, false);
    expect(t.variable12).toEqual(s);
    expect(t.variableMedian).toBe(0);
    expect(t.variableMax).toBe(250);
  });

  test('balance7 winds the balance back through the transactions since each day', async () => {
    const { db, tx } = await setup();
    await tx('2026-10-09', -2000, 'boodschappen'); // yesterday
    await tx('2026-10-10', -500, 'boodschappen'); // today
    // balance now 1000.00 -> end of yesterday 1005.00 -> end of the 8th 1025.00
    const b = await getBalance7(db, NOW, false);
    expect(b).toHaveLength(7);
    expect(b[6]).toBe(100500);
    expect(b[5]).toBe(102500);
    expect(b[0]).toBe(102500);
  });

  test('the donut groups the cycle receipt lines by kind into the six slices', async () => {
    const { db } = await setup();
    expect(await getDonut(db, cycle, false)).toEqual([]);
    const line = (cents: number) => ({ name: 'x', qty: 1, unitPriceCents: null, lineTotalCents: cents, discountCents: 0 });
    const mk = async (date: string, lines: [number, string | null][]) => {
      const { itemIds } = await insertReceipt(db, { source: 'photo', merchant: 'AH', store: null, purchasedAt: date, totalCents: lines.reduce((a, l) => a + l[0], 0), imagePath: null, rawJson: '{}', status: 'parsed' }, lines.map(([c]) => line(c)));
      for (const [n, [, kind]] of lines.entries()) await db.update(receiptItems).set({ itemKind: kind as never }).where(eq(receiptItems.id, itemIds[n]));
    };
    await mk('2026-10-03T10:00:00.000Z', [[500, 'staple'], [300, 'fresh'], [200, 'drink'], [100, 'alcohol'], [250, 'household'], [50, null]]);
    await mk('2026-09-10T10:00:00.000Z', [[9999, 'staple']]); // previous cycle: not counted
    expect(await getDonut(db, cycle, false)).toEqual([
      { key: 'staple', label: 'staple', colorKey: 'boodschappen', cents: 500 },
      { key: 'vers', label: 'vers', colorKey: 'vers', cents: 300 },
      { key: 'drank', label: 'drank', colorKey: 'vervoer', cents: 300 },
      { key: 'huishouden', label: 'huishouden', colorKey: 'huishouden', cents: 300 },
    ]);
  });

  test('health: nothing before the first close; then the stored rows plus the open cycle', async () => {
    const { db } = await setup();
    expect(await getHealthSeries(db, false, cycle)).toEqual([]);
    const [{ id }] = await db.insert(cycles).values({ startDate: '2026-08-24', endDate: '2026-09-23', expectedIncomeCents: 0, closed: 1 }).returning({ id: cycles.id });
    await db.insert(healthScores).values({ cycleId: id, savingsRateBps: 1000, bufferMonthsX100: 100, fixedRatioBps: 5000, discretionaryRatioBps: 1000, computedAt: 't' });
    await db.insert(goals).values({ label: 'Buffer', targetCents: 1, monthlyContributionCents: 0, isBuffer: 1 });
    const cards = await getHealthSeries(db, false, cycle);
    expect(cards).toHaveLength(4);
    expect(cards[0].series).toHaveLength(2); // the stored cycle and the open one
    expect(cards[0].series[0]).toBe(10);
    // the open cycle has no income yet: its ratios divide by nothing and read 0, never NaN
    expect(cards[0].series[1]).toBe(0);
  });
});

describe('Q1: Today\'s safe-to-spend uses the engine\'s variable spend', () => {
  const explainOf = async (db: Awaited<ReturnType<typeof setup>>['db']) => (await loadToday(db, { now: NOW, lang: 'en', demo: false, state: null })).explain!;

  test('with no budget rows every variable category counts; the day bars too', async () => {
    const { db, tx } = await setup();
    await tx('2026-10-02', -5000, 'boodschappen');
    await tx('2026-10-03', -2000, 'uiteten');
    expect((await explainOf(db)).variableCents).toBe(7000);
    const m = await loadToday(db, { now: NOW, lang: 'en', demo: false, state: null });
    expect(m.daily?.totalCents).toBe(7000);
  });

  test('with only some categories budgeted, spend in the others still counts', async () => {
    const { db, cat, tx } = await setup();
    await db.insert(budgets).values({ categoryId: cat.boodschappen, limitCents: 30000, createdAt: 't' });
    await tx('2026-10-02', -5000, 'boodschappen');
    await tx('2026-10-03', -2000, 'kleding');
    await tx('2026-10-04', -1000, 'vervoer');
    expect((await explainOf(db)).variableCents).toBe(8000);
  });
});

describe('Q3: the Plan hub fixed-cost total', () => {
  test('confirmed costs only, a yearly one as a month\'s share', async () => {
    const { db, commitment } = await setup();
    await commitment('Huur', 100000, 'monthly', 1, 'wonen');
    await commitment('Verzekering', 120000, 'yearly', 15, 'verzekeringen', { dueMonth: 3 });
    await commitment('Candidate', 50000, 'monthly', 5, 'abonnementen', { confirmed: 0 });
    const rows = (await listCommitments(db)).filter((c) => c.active);
    const hub = (demo: boolean) => buildPlanHub({
      state: null, now: DEMO_NOW, lang: 'en', demo, payday: 24, incomeCents: 0, incomeSourceCount: 0, counts: { fixed: 0, income: 0, senders: 0 }, commitments: rows,
      candidates: [], provisionsCents: 0, goals: [], wishlist: [], liabilitiesCents: 0, budgetsTotalCents: 0, contracts: [], alerts: [],
    } as unknown as Parameters<typeof buildPlanHub>[0]).rows.find((r) => r.key === 'fixed')!.value;
    expect(hub(false)).toContain('1,100'); // 1000 + 1200 / 12, not 1500 nor 2700
    expect(hub(false)).toContain('2');
    expect(hub(true)).toContain('2,700'); // the demo keeps its own sum of every active row
  });
});
