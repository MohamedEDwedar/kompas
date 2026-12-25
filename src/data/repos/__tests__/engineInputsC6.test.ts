import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { budgets, categories, commitments, goals, incomeSources, provisions, shareHousehold, shareMembers, shareSettlements, shareSplits, transactions } from '@/data/schema';
import { cycleQuantities, reserveOf, type CycleInputs } from '@/engine/budget';
import { cycleFor } from '@/engine/cycle';
import { resolvePeriod } from '@/engine/period';
import { proposePlan, simulatePlan } from '@/engine/plan';
import { rolloverCyclesIfNeeded } from '@/services/sync/rollover';
import { syntheticIds } from '@/sharing/yourShare';
import { loadCycleInputsMany } from '../cycleBatch';
import { ensureCurrentCycle } from '../cycles';
import { loadCycleInputs, loadPlanInputs } from '../engineInputs';
import { upsertAccount } from '../import';
import { addPurchase } from '../liabilities';
import { moneyTotals } from '../money';
import { setSetting } from '../settings';

// Clarity C6: the readers hand the engine a fixed cost's contract, reserve and certainty, and a shared one's part of the reserve.
const at = (d: string) => cycleFor(24, new Date(`${d}T12:00:00Z`));
const SEP = at('2026-09-13'); // 24 Aug – 23 Sep 2026
const OCT = at('2026-10-10'); // 24 Sep – 23 Oct 2026
const MAR = at('2027-03-10'); // 24 Feb – 23 Mar 2027

async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const cat = Object.fromEntries((await db.select({ id: categories.id, key: categories.key }).from(categories)).map((c) => [c.key, c.id]));
  const accountId = await upsertAccount(db, { iban: 'NL00TEST0000000001', provider: 'camt', currency: 'EUR' });
  await db.insert(incomeSources).values({ label: 'Salaris', amountCents: 330000, cadence: 'monthly', dayOfMonth: 24, isPrimary: 1, confirmed: 1, active: 1 });
  let n = 0;
  const cost = async (label: string, amountCents: number, cadence: 'monthly' | 'quarterly' | 'yearly', dueDay: number, dueMonth: number | null, o: Partial<typeof commitments.$inferInsert> = {}) =>
    (await db.insert(commitments).values({ label, amountCents, cadence, dueDay, dueMonth, categoryId: cat.wonen, confirmed: 1, active: 1, ...o }).returning({ id: commitments.id }))[0].id;
  const debit = async (date: string, cents: number, o: Partial<typeof transactions.$inferInsert> = {}) => {
    n++;
    await db.insert(transactions).values({ accountId, bookingDate: date, amountCents: -cents, descriptionRaw: `t${n}`, merchantKey: `name:t${n}`, categoryId: cat.wonen, source: 'camt', dedupeHash: `h${n}`, createdAt: 't', ...o });
  };
  const household = async () => {
    await db.insert(shareHousehold).values({ id: 'h', name: 'Home', myMemberId: 'me', createdAt: 't' });
    for (const id of ['me', 'other']) await db.insert(shareMembers).values({ id, name: id, color: 'brand', publicKey: 'AAAA', joinedAt: '2026-01-01T09:00:00.000Z' });
  };
  const split = (shareId: string, label: string, amountCents: number, cadence: 'monthly' | 'quarterly' | 'yearly', dueDay: number, dueMonth: number | null, o: Partial<typeof shareSplits.$inferInsert> = {}) =>
    db.insert(shareSplits).values({ shareId, kind: 'commitment', label, amountCents, payerId: 'me', mode: 'equal', since: '2026-02-01', cadence, dueDay, dueMonth, categoryKey: 'wonen', ...o });
  return { db, cat, cost, debit, household, split };
}

const partsSum = (i: CycleInputs) => {
  const q = cycleQuantities(i);
  return q.incomeExpectedCents - q.fixedForLeftCents - q.instalmentsDueCents - q.setAsideCents - q.savingsTargetCents - q.variableSpentCents;
};

test('loadCycleInputs hands the engine each fixed cost\'s contract, reserve and certainty, and whether it is an estimate', async () => {
  const { db, cost } = await setup();
  await cost('Waterschap', 24000, 'yearly', 12, 3, { reserveCents: 2500, merchantKey: 'provision:1', detectedJson: '{"origin":"provision"}' });
  await cost('Netflix', 1200, 'monthly', 6, null, { startDate: '2026-01-01', endDate: '2026-12-31', noticeDays: 30, detectedJson: '{"seen":6}' });
  await cost('Sport', 3000, 'monthly', 6, null, { merchantKey: 'name:SPORT', detectedJson: '{"seen":6}' });
  const EDITED = { merchantKey: 'calendar:vakantie', detectedJson: '{"origin":"provision","edited":true}' };
  await cost('Vakantie', 60000, 'yearly', 1, 7, EDITED);
  await cost('Kast', 60000, 'yearly', 1, 7, { ...EDITED, endDate: '2030-01-01' });
  await cost('Niets', 6000, 'yearly', 1, 7, { ...EDITED, reserveCents: 0 });
  await cost('Maand', 1000, 'monthly', 1, null, EDITED);
  const i = await loadCycleInputs(db, SEP);
  const by = Object.fromEntries(i.commitments.map((c) => [c.label, c]));
  expect(by.Waterschap).toMatchObject({ startDate: null, endDate: null, noticeDays: null, reserveCents: 2500, certain: false, estimate: true });
  expect(by.Netflix).toMatchObject({ startDate: '2026-01-01', endDate: '2026-12-31', noticeDays: 30, reserveCents: null, certain: true, estimate: false });
  expect(by.Sport).toMatchObject({ certain: false, estimate: false });
  // Ruling F-2: the owner's edit does not make it a bill, the bank has never shown one. Only a monthly one, or one that sets nothing aside: else it would count nowhere.
  expect(by.Vakantie).toMatchObject({ certain: false, estimate: true });
  expect(by.Kast).toMatchObject({ certain: false, estimate: true });
  expect(by.Niets).toMatchObject({ certain: true, estimate: false });
  expect(by.Maand).toMatchObject({ certain: true, estimate: false });
  const q = cycleQuantities(i);
  expect([q.fixedForLeftCents, q.setAsideCents]).toEqual([5200, 12500]);
});

test('the batch reader (closed periods) agrees on contracts and reserve', async () => {
  const { db, cost } = await setup();
  await cost('Waterschap', 24000, 'yearly', 12, 3, { endDate: '2026-08-01' });
  const [many] = await loadCycleInputsMany(db, [SEP]);
  expect(many.commitments).toEqual((await loadCycleInputs(db, SEP)).commitments);
  expect(many.commitments[0].endDate).toBe('2026-08-01');
  expect(reserveOf(many.commitments[0], SEP)).toBe(0); // ended before the period
  expect(cycleQuantities(many).setAsideCents).toBe(0);
});

test('a shared yearly cost with an owner-set reserve sets aside only your share, also in a period without its due date', async () => {
  const { db, cost, household, split } = await setup();
  const id = await cost('Verzekering', 24000, 'yearly', 12, 3, { reserveCents: 2000 });
  await household();
  await split('s1', 'Verzekering', 24000, 'yearly', 12, 3, { attachedId: id });
  for (const cycle of [SEP, MAR]) {
    const i = await loadCycleInputs(db, cycle);
    expect(i.commitments.find((c) => c.id === id)).toMatchObject({ amountCents: 12000, reserveCents: 1000 }); // 2000 × 12000 ÷ 24000
    expect(cycleQuantities(i).setAsideCents).toBe(1000);
    expect((await loadCycleInputsMany(db, [cycle]))[0].commitments).toEqual(i.commitments);
  }
});

test('a shared rent whose contract ended but is still debited counts your share, not the whole', async () => {
  const { db, cost, debit, household, split } = await setup();
  const id = await cost('Huur', 100000, 'monthly', 1, null, { endDate: '2026-08-31' });
  await household();
  await split('s1', 'Huur', 100000, 'monthly', 1, null, { attachedId: id });
  expect(cycleQuantities(await loadCycleInputs(db, OCT)).fixedForLeft).toEqual([]); // not debited: over
  await debit('2026-10-01', 100000, { commitmentId: id });
  expect(cycleQuantities(await loadCycleInputs(db, OCT)).fixedForLeft).toEqual([{ id, label: 'Huur', amountCents: 50000 }]);
});

test('a shared cost changed from yearly to monthly: the periods of the old split hold your share of its reserve, the next your share of a month', async () => {
  const { db, cost, debit, household, split } = await setup();
  const id = await cost('Verzekering', 2000, 'monthly', 12, null); // was 24000 a year, due 12 March, until 15 March
  await household();
  await split('s1', 'Verzekering', 24000, 'yearly', 12, 3, { attachedId: id, until: '2027-03-15' });
  await split('s2', 'Verzekering', 2000, 'monthly', 12, null, { attachedId: id, since: '2027-03-15' });
  await debit('2027-03-12', 24000, { commitmentId: id });
  const cycles = [OCT, at('2027-02-10'), MAR, at('2027-04-10')];
  const many = await loadCycleInputsMany(db, cycles);
  const left: number[][] = [];
  for (const [k, cycle] of cycles.entries()) {
    const one = await loadCycleInputs(db, cycle);
    expect(many[k]).toEqual(one);
    const q = cycleQuantities(one);
    left.push([q.fixedForLeftCents, q.setAsideCents, q.fixedPaidCents]);
  }
  expect(left).toEqual([[0, 1000, 0], [0, 1000, 0], [0, 1000, 12000], [1000, 0, 0]]);
});

/** Monthly, quarterly, yearly, ended, shared and converted costs, paid and unpaid ones, with one of every other term of Left to spend. */
async function everyKind() {
  const s = await setup();
  const { db, cat, cost, debit, household, split } = s;
  const paid = async (date: string, id: number, cents: number) => debit(date, cents, { commitmentId: id });
  await paid('2026-10-01', await cost('Huur', 100000, 'monthly', 1, null), 100000);
  await cost('Internet', 4000, 'monthly', 5, null);
  await paid('2026-10-10', await cost('Water', 9000, 'quarterly', 10, 1), 9000);
  await cost('Gemeente', 6000, 'quarterly', 15, 1, { reserveCents: 2500 });
  await paid('2026-10-12', await cost('Verzekering', 24000, 'yearly', 12, 10), 24000);
  await cost('Wegenbelasting', 12000, 'yearly', 12, 3);
  await cost('Contributie', 5000, 'yearly', 20, 10, { reserveCents: 0 });              // sets nothing aside: in full when due
  await paid('2026-10-03', await cost('Krant', 1500, 'monthly', 3, null, { endDate: '2026-08-31' }), 1500); // ended, still debited
  await cost('Sport', 2000, 'monthly', 3, null, { endDate: '2026-08-31' });            // ended
  await paid('2026-10-02', await cost('Domein', 3600, 'yearly', 2, 10, { endDate: '2026-08-31' }), 3600);
  await cost('Vakantie', 120000, 'yearly', 1, 10, { merchantKey: 'provision:1', detectedJson: '{"origin":"provision"}' });
  await cost('APK', 6000, 'yearly', 5, 10, { merchantKey: 'calendar:apk', detectedJson: '{"origin":"provision","edited":true}' });
  const energie = await cost('Energie', 20000, 'monthly', 2, null);
  await paid('2026-10-02', energie, 20000);
  const opstal = await cost('Opstal', 36000, 'yearly', 1, 3, { reserveCents: 2000 });
  await household();
  await split('s1', 'Energie', 20000, 'monthly', 2, null, { attachedId: energie });
  await split('s2', 'Opstal', 36000, 'yearly', 1, 3, { attachedId: opstal });
  await split('s3', 'Alarm', 9000, 'quarterly', 8, 1, { payerId: 'other' });           // the other's cost, due 8 Oct
  await split('s4', 'Fonds', 2400, 'yearly', 1, 2, { payerId: 'other' });              // the other's cost, not due
  await db.insert(shareSettlements).values({ fromId: 'me', toId: 'other', amountCents: 4500, day: '2026-10-09', createdAt: 't' }); // pays Alarm
  await db.insert(provisions).values({ label: 'Oud', annualAmountCents: 8400, monthlySetAsideCents: 700, categoryId: cat.overig, active: 1 });
  await db.insert(goals).values({ label: 'Buffer', targetCents: 500000, monthlyContributionCents: 25000, active: 1 });
  await addPurchase(db, { provider: 'klarna', merchant: 'Coolblue', amountCents: 20000, plan: 'in_3', categoryId: cat.kleding, firstDue: '2026-09-11', date: '2026-09-11' }); // 6667 on 11 Oct
  await debit('2026-10-04', 6000, { categoryId: cat.boodschappen });
  return s;
}

test('every kind of fixed cost: each is in one term of Left to spend, once', async () => {
  const { db } = await everyKind();
  const q = cycleQuantities(await loadCycleInputs(db, OCT));
  expect(q.fixedForLeft.map((r) => [r.label, r.amountCents])).toEqual([
    ['Huur', 100000], ['Domein', 3600], ['Energie', 10000], ['Krant', 1500], ['Internet', 4000], ['Contributie', 5000],
  ]);
  expect(q.fixedForLeftCents).toBe(124100);
  // Water 3000, Gemeente 2500, Verzekering 2000, Wegenbelasting 1000, Vakantie 10000, APK 500, Opstal 1000, Alarm 1500, Fonds 100
  expect(q.reserveCents).toBe(21600);
  expect(q.setAsideCents).toBe(22300);
  expect(q.instalmentsDueCents).toBe(6667);
  expect(q.safeCents).toBe(330000 - 124100 - 6667 - 22300 - 25000 - 6000);
  // What falls due keeps its full amounts (the Fixed screen): an estimate is no bill, edited (APK) or not, and the settle-up paid Alarm, not the spread Fonds.
  expect(q.fixedDueCents).toBe(167600);
  expect(q.remaining.map((r) => [r.label, r.amountCents])).toEqual([['Internet', 4000], ['Gemeente', 6000], ['Contributie', 5000]]);

  // March holds the bill of Opstal: 20 a month of its 360 a year leaves 120 to pay then, half of it yours (ruling W-3).
  const m = cycleQuantities(await loadCycleInputs(db, MAR));
  expect([m.fixedForLeftCents, m.setAsideCents, m.instalmentsDueCents, m.safeCents]).toEqual([120000, 22300, 0, 162700]);
});

test('the reader of one period and the reader of many give the same quantities, and the parts add up to Left to spend in each', async () => {
  const { db } = await everyKind();
  const cycles = Array.from({ length: 15 }, (_, k) => cycleFor(24, new Date(Date.UTC(2026, 6 + k, 10, 12)))); // Jul 2026 – Sep 2027
  const many = await loadCycleInputsMany(db, cycles);
  for (const [k, cycle] of cycles.entries()) {
    const one = await loadCycleInputs(db, cycle);
    expect(many[k]).toEqual(one);
    const q = cycleQuantities(one);
    expect(cycleQuantities(many[k])).toEqual(q);
    expect(q.safeCents).toBe(partsSum(one));
    expect(q.fixedForLeft.reduce((a, r) => a + r.amountCents, 0)).toBe(q.fixedForLeftCents);
  }
});

test('the plan\'s inputs are Left to spend\'s fixed terms without the instalments, and its fixed costs add up to them', async () => {
  const { db } = await everyKind();
  const i = await loadPlanInputs(db, OCT, SEP);
  const q = cycleQuantities(await loadCycleInputs(db, OCT));
  expect([i.fixedDueCents, i.provisionsCents]).toEqual([124100, 22300]);
  expect(i.commitments.reduce((a, c) => a + c.amountCents, 0)).toBe(q.fixedForLeftCents + q.reserveCents);
  expect(i.commitments.reduce((a, c) => a + c.amountCents, 0) + q.provisionsMonthlyCents).toBe(i.fixedDueCents + i.provisionsCents);
  expect(new Set(i.commitments.map((c) => c.id)).size).toBe(i.commitments.length);
  const by = Object.fromEntries(i.commitments.map((c) => [c.label, c]));
  expect(by.Verzekering.amountCents).toBe(2000); // due in the period, yet only its reserve is in the total
  expect(by.Fonds).toEqual({ id: syntheticIds(['s1', 's2', 's3', 's4']).get('s4'), label: 'Fonds', amountCents: 100 });
  expect(by.Sport).toBeUndefined();
  // Without budgets the plan's free money is Left to spend before this period's variable spend and instalments: a budget holds a pay-later order on its day.
  const before = simulatePlan(i, [], []);
  expect(before.freeCents).toBe(q.safeCents + q.variableSpentCents + q.instalmentsDueCents);
  expect(simulatePlan(i, [], [by.Verzekering.id]).freeCents - before.freeCents).toBe(2000);
});

test('a pay-later habit of 60 a month moves the proposal\'s gap once: through the category\'s median, not also through its instalments', async () => {
  const run = async (habit: boolean) => {
    const { db, cat, debit } = await setup();
    await setSetting(db, 'payday', 24);
    await db.insert(budgets).values({ categoryId: cat.kleding, limitCents: 20000, createdAt: 't' });
    for (const m of ['04', '05', '06', '07', '08', '09']) {
      await ensureCurrentCycle(db, at(`2026-${m}-10`), 330000);
      await debit(`2026-${m}-05`, 1000, { categoryId: cat.kleding });
      // Bought on the 11th, paid on the 11th of the next month: September's falls due in the current period.
      if (habit) await addPurchase(db, { provider: 'klarna', merchant: 'Zalando', amountCents: 6000, plan: 'pay_later_30', categoryId: cat.kleding, date: `2026-${m}-11`, firstDue: `2026-${String(Number(m) + 1).padStart(2, '0')}-11` });
    }
    expect((await rolloverCyclesIfNeeded(db, new Date('2026-10-10T12:00:00Z'))).closed).toBe(6);
    const i = await loadPlanInputs(db, OCT, SEP);
    return { i, q: cycleQuantities(await loadCycleInputs(db, OCT)), gap: proposePlan(i).gapCents, free: simulatePlan(i, [], []).freeCents };
  };
  const without = await run(false), habit = await run(true);
  expect([without.i.categories[0].medianCents, habit.i.categories[0].medianCents]).toEqual([1000, 7000]);
  expect(habit.gap - without.gap).toBe(6000);
  expect(habit.free).toBe(without.free); // the limits are the same, and they hold the order
  expect(without.q.safeCents - habit.q.safeCents).toBe(6000); // Left to spend keeps its instalments
});

// P-11: what a shop gives back, filed under Refund, comes off the variable spend in the period it arrives, as it comes off Money's Out.
test('a credit filed under Refund lowers the variable spend of its own period, in both readers and as in Money', async () => {
  const { db, cat, debit } = await setup();
  await debit('2026-09-01', 10000, { categoryId: cat.kleding });
  await debit('2026-09-02', 5000, { categoryId: cat.boodschappen });
  await debit('2026-09-12', -10000, { categoryId: cat.terugbetaling });
  await debit('2026-09-28', 8000, { categoryId: cat.kleding });
  await debit('2026-10-02', -3000, { categoryId: cat.terugbetaling });
  await debit('2027-03-01', 1000, { categoryId: cat.kleding });
  await debit('2027-03-02', -4000, { categoryId: cat.terugbetaling }); // more back than spent: nothing spent
  const cycles = [SEP, OCT, MAR];
  const spent = [5000, 5000, 0];
  expect(await Promise.all(cycles.map(async (c) => (await loadCycleInputs(db, c)).variableSpentCents))).toEqual(spent);
  expect((await loadCycleInputsMany(db, cycles)).map((i) => i.variableSpentCents)).toEqual(spent);
  const money = (c: typeof SEP) => moneyTotals(db, resolvePeriod({ kind: 'range', from: c.start, to: c.end }, { payday: 24, today: c.end, firstBooking: null }));
  expect([(await money(SEP)).now.outVariableCents, (await money(OCT)).now.outVariableCents]).toEqual([5000, 5000]);
});
test('not one that belongs to an income or a fixed cost', async () => {
  const { db, cat, cost, debit } = await setup();
  const gym = await cost('Gym', 3000, 'monthly', 1, null);
  const [{ id: job }] = await db.select({ id: incomeSources.id }).from(incomeSources);
  await debit('2026-09-01', 10000, { categoryId: cat.kleding });
  await debit('2026-09-05', -3000, { categoryId: cat.terugbetaling, commitmentId: gym });
  await debit('2026-09-06', -2000, { categoryId: cat.terugbetaling, incomeSourceId: job });
  expect((await loadCycleInputs(db, SEP)).variableSpentCents).toBe(10000);
  expect((await loadCycleInputsMany(db, [SEP]))[0].variableSpentCents).toBe(10000);
});
