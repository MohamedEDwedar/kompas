import { eq } from 'drizzle-orm';
import { accounts, bankConnections, commitments, goals, liabilities, shareMembers } from '@/data/schema';
import { affordView, yourShare, type AffordReady } from '@/engine/afford';
import { cycleQuantities } from '@/engine/budget';
import { cycleFor } from '@/engine/cycle';
import { monthlyOn } from '@/lib/dateMath';
import { affordHome, anyView, ask, at, viewOf, type AffordHome } from '@/test-utils/affordHome';
import { loadAffordFacts } from '../afford';
import { currentCycle, loadCycleInputs } from '../engineInputs';
import { setSetting } from '../settings';

jest.mock('@/lib/clock', () => ({ ...jest.requireActual('@/lib/clock'), getClock: () => () => new Date('2026-11-20T12:00:00Z') }));

// What the loader reads, and the periods the engine projects from it. The answers themselves: affordHouseholds.test.ts.
const TODAY = '2026-10-14';
const home = async (o: { read?: 0 } = {}) => {
  const h = await affordHome({ balance: 120000, ...o });
  await h.paid('2026-09-24');
  await h.cost('Huur', 100000, 1, {}, '2026-10-01');
  return h;
};
const lefts = (v: AffordReady, n = 4) => v.ahead.slice(0, n).map((p) => [p.start, p.leftCents]);

describe('the periods', () => {
  test('this one, the three after it, and the twelve a saving plan may run through', async () => {
    const h = await home();
    await h.groceries('2026-10-05', 100000);
    const v = await viewOf(h, TODAY);
    expect(v.target).toEqual({ start: '2026-09-24', end: '2026-10-23', days: 10, leftCents: 100000, ordinaryPerDayCents: 6667, takenOff: [] });
    expect(v.later).toEqual([
      { start: '2026-10-24', end: '2026-11-23', days: 31, leftCents: 200000, ordinaryPerDayCents: 6452, takenOff: [] },
      { start: '2026-11-24', end: '2026-12-23', days: 30, leftCents: 200000, ordinaryPerDayCents: 6667, takenOff: [] },
      { start: '2026-12-24', end: '2027-01-23', days: 31, leftCents: 200000, ordinaryPerDayCents: 6452, takenOff: [] },
    ]);
    expect(v.ahead.map((p) => p.start)).toEqual(Array.from({ length: 12 }, (_, k) => monthlyOn(2026, 10 + k, 24)));
    expect([v.day, v.today, v.payday]).toEqual([TODAY, TODAY, 24]);
  });

  test('a day further on: its own period and the three after it; the plan still starts on the next payday', async () => {
    const h = await home();
    const v = await viewOf(h, TODAY, '2027-03-01');
    expect([v.day, v.target.start, v.later.map((p) => p.start), v.ahead[0].start]).toEqual(['2027-03-01', '2027-02-24', ['2027-03-24', '2027-04-24', '2027-05-24'], '2026-10-24']);
    expect((await viewOf(h, TODAY, '2026-10-24')).target.start).toBe('2026-10-24'); // payday is the next period
    const inside = await viewOf(h, TODAY, '2026-10-23');
    expect([inside.day, inside.target.start, inside.target.days]).toEqual(['2026-10-23', '2026-09-24', 10]);
    const past = await viewOf(h, TODAY, '2026-09-01');
    expect([past.day, past.target.start]).toEqual([TODAY, '2026-09-24']);
  });

  test('a year to the day, and no further', async () => {
    const f = await loadAffordFacts((await home()).db, at(TODAY));
    expect(affordView(f, '2027-10-14')).toMatchObject({ ready: true, day: '2027-10-14', target: { start: '2027-09-24' } });
    expect(affordView(f, '2027-10-15')).toEqual({ ready: false, missing: 'date' });
  });

  test.each([[31, '2026-10-31', '2026-11-30', '2027-01-31', '2027-02-28'], [1, '2026-11-01', '2026-12-01', '2027-02-01', '2027-03-01']])('payday %s: every period once, on its own payday', async (payday, first, second, fourth, fifth) => {
    const h = await home();
    await setSetting(h.db, 'payday', payday);
    const starts = (await viewOf(h, TODAY)).ahead.map((p) => p.start);
    expect([starts[0], starts[1], starts[3], starts[4], new Set(starts).size]).toEqual([first, second, fourth, fifth, 12]);
  });

  test('payday the 1st and a salary booked on 30 October: the period of November starts then, and December\'s is the next one', async () => {
    const h = await affordHome({ balance: 120000 });
    await setSetting(h.db, 'payday', 1);
    await h.paid('2026-10-01', '2026-10-30');
    const v = await viewOf(h, '2026-10-30');
    expect([v.target.start, v.target.end, v.later.map((p) => p.start)]).toEqual(['2026-10-30', '2026-11-30', ['2026-12-01', '2027-01-01', '2027-02-01']]);
  });
});

describe('a later period has its own terms', () => {
  test('an instalment only in the period it falls in', async () => {
    const h = await home();
    await h.order(30900, '2026-11-28');
    expect(lefts(await viewOf(h, TODAY))).toEqual([['2026-10-24', 200000], ['2026-11-24', 169100], ['2026-12-24', 200000], ['2027-01-24', 200000]]);
  });
  test('a yearly bill that sets nothing aside: in full in its own period', async () => {
    const h = await home();
    await h.cost('Vakantiehuis', 60000, 10, { cadence: 'yearly', dueMonth: 12, reserveCents: 0 });
    expect(lefts(await viewOf(h, TODAY))).toEqual([['2026-10-24', 200000], ['2026-11-24', 140000], ['2026-12-24', 200000], ['2027-01-24', 200000]]);
  });
  test('a yearly bill with a reserve: the same amount in every period, and in its own one what was not set aside yet (C6, F-1)', async () => {
    const h = await home();
    const id = await h.cost('Verzekering', 60000, 10, { cadence: 'yearly', dueMonth: 12 });
    // Set aside since 1 October, 10 December is in the third period: 600 - 3 x 50 = 450
    expect(lefts(await viewOf(h, TODAY)).map((x) => x[1])).toEqual([195000, 150000, 195000, 195000]);
    await h.db.update(commitments).set({ reserveSince: null }).where(eq(commitments.id, id)); // for a year already
    expect(lefts(await viewOf(h, TODAY)).map((x) => x[1])).toEqual([195000, 195000, 195000, 195000]);
  });
  test.each(['me', 'sa'] as const)('a yearly bill of 1.200 shared in half, paid by %s: your 600 is set aside, and the rest of it counts in its own period', async (payer) => {
    const h = await home();
    const id = payer === 'me' ? await h.cost('Opstal', 120000, 5, { cadence: 'yearly', dueMonth: 11 }) : null;
    await h.share({ id, label: 'Opstal', cents: 120000, dueDay: 5, payer, since: '2026-10-01', cadence: 'yearly', dueMonth: 11 });
    const v = await viewOf(h, TODAY);
    expect([v.target.leftCents, ...lefts(v, 2).map((x) => x[1])]).toEqual([195000, 145000, 195000]); // 50 a period; 5 November is in the second one: 600 - 2 x 50
    expect(v.beyondDue).toMatchObject(payer === 'me' ? [{ day: '2026-11-05', cents: 60000, returns: true }] : []); // the other 600, which you pay first
  });
  test('all twelve are what Today reads when they come: set-asides of the first year and typed ones, contracts, orders, shares that start and stop', async () => {
    const h = await home();
    await h.cost('Autoverzekering', 60000, 5, { cadence: 'yearly', dueMonth: 11 });
    await h.cost('Water', 9000, 28, { cadence: 'quarterly', dueMonth: 12, reserveCents: 2000 });
    await h.cost('Belasting', 48000, 28, { cadence: 'yearly', dueMonth: 2, reserveCents: 0 });
    await h.cost('Sport', 36000, 15, { cadence: 'yearly', dueMonth: 3, startDate: '2026-12-01', endDate: '2027-06-30' });
    await h.order(20000, '2026-12-01');
    await h.loan(90000, 30000, 5); // until 5 January (C-67)
    const own = await h.cost('Opstal', 72000, 10, { cadence: 'yearly', dueMonth: 5 });
    await h.share({ id: own, label: 'Opstal', cents: 72000, dueDay: 10, payer: 'me', since: '2026-11-15', cadence: 'yearly', dueMonth: 5 });
    await h.share({ id: null, label: 'Internet', cents: 5000, dueDay: 2, payer: 'sa', since: '2026-10-10', until: '2027-02-10' });
    await h.share({ id: null, label: 'Reis', cents: 120000, dueDay: 20, payer: 'sa', since: '2026-10-10', cadence: 'yearly', dueMonth: 4 });
    const v = await viewOf(h, TODAY);
    const read = [];
    for (const [k, p] of v.ahead.entries()) {
      await h.db.update(liabilities).set({ currentBalanceCents: Math.max(0, 90000 - k * 30000) }).where(eq(liabilities.label, 'Lening'));
      const cycle = cycleFor(24, at(p.start));
      const inputs = await loadCycleInputs(h.db, cycle);
      const q = cycleQuantities(inputs); // of a day when nothing is spent or paid yet
      // Usual is without what only this period has: the part of a yearly or quarterly bill that was not set aside, all of it when nothing is (C-30).
      // Nor is it with what was paid later (C-37).
      const once = q.instalmentsDueCents + q.fixedForLeft.filter((x) => inputs.commitments.find((c) => c.id === x.id)?.cadence !== 'monthly').reduce((sum, x) => sum + x.amountCents, 0);
      read.push({ start: cycle.start, end: cycle.end, days: cycle.left, leftCents: q.safeCents, ordinaryPerDayCents: Math.round((q.safeCents + once) / cycle.days), takenOff: [] });
    }
    expect(v.ahead).toEqual(read);
    expect(new Set(read.map((x) => x.leftCents)).size).toBeGreaterThan(6);
  });
  test('a quarterly bill of 90 on the 5th of November and February, set aside since 1 October: 30 once, then nothing', async () => {
    const h = await home();
    await h.cost('Water', 9000, 5, { cadence: 'quarterly', dueMonth: 11 });
    expect(lefts(await viewOf(h, TODAY)).map((x) => x[1])).toEqual([194000, 197000, 197000, 197000]); // 60 is there in November, 90 in February
  });
  test('a contract that ends in between, and one that starts', async () => {
    const h = await home();
    await h.cost('Sport', 2900, 5, { endDate: '2026-12-31' }, '2026-10-05');
    await h.cost('Krant', 1000, 5, { startDate: '2027-01-01' });
    // 5 November and 5 December with Sport; 5 January and 5 February with Krant
    expect(lefts(await viewOf(h, TODAY)).map((x) => x[1])).toEqual([197100, 197100, 199000, 199000]);
  });
  test('a yearly income in its own month', async () => {
    const h = await home();
    await h.income({ label: '13e maand', amountCents: 245000, cadence: 'yearly', month: 12, dayOfMonth: 20, isPrimary: 0 });
    expect(lefts(await viewOf(h, TODAY)).map((x) => x[1])).toEqual([200000, 445000, 200000, 200000]);
  });
  test('a share that starts after its day in this period, and one that stops (C-23)', async () => {
    const h = await affordHome({ balance: 120000 });
    await h.paid('2026-09-24');
    await h.share({ id: null, label: 'Huur', cents: 100000, dueDay: 1, payer: 'sa', since: '2026-10-10', until: '2026-12-15' });
    const v = await viewOf(h, TODAY);
    expect([v.target.leftCents, ...lefts(v).map((x) => x[1])]).toEqual([300000, 250000, 250000, 300000, 300000]); // your half on 1 November and 1 December
    expect(v.beyondDue).toMatchObject([{ day: '2026-11-01', cents: 50000, returns: false }, { day: '2026-12-01', cents: 50000, returns: false }]); // Due has neither
  });
  test('your own cost, shared from the next period on: whole now, your part later, and the bank still takes all of it', async () => {
    const h = await affordHome({ balance: 120000 });
    await h.paid('2026-09-24');
    const id = await h.cost('Huur', 100000, 1, {}, '2026-10-01');
    await h.share({ id, label: 'Huur', cents: 100000, dueDay: 1, payer: 'me', since: '2026-10-10' });
    const v = await viewOf(h, TODAY);
    expect([v.target.leftCents, ...lefts(v, 2).map((x) => x[1])]).toEqual([200000, 250000, 250000]);
    // Due takes 1.000 on 1 November: 500 of it is not yours, and is there again when it is settled
    expect(v.beyondDue.slice(0, 2)).toMatchObject([{ day: '2026-11-01', cents: -50000, returns: false }, { day: '2026-11-01', cents: 50000, returns: true }]);
  });
  test('what is put aside every month comes off all of them, what is spent now off none', async () => {
    const h = await home();
    await h.groceries('2026-10-05', 170000);
    await h.db.insert(goals).values({ label: 'Vakantie', targetCents: 100000, monthlyContributionCents: 25000 });
    const v = await viewOf(h, TODAY);
    expect([v.target.leftCents, ...v.later.map((p) => p.leftCents)]).toEqual([5000, 175000, 175000, 175000]);
  });
});

test('Left to spend is Today\'s own figure, thirteen periods in a row', async () => {
  const h = await home();
  await h.cost('Water', 2900, 5, { cadence: 'quarterly', dueMonth: 2 });
  await h.cost('Belasting', 48000, 28, { cadence: 'yearly', dueMonth: 2, reserveCents: 0 });
  await h.order(20000, '2026-12-01');
  const got = [], want = [];
  for (let k = 0; k < 13; k++) {
    const day = monthlyOn(2026, 1 + k, 10);
    await h.groceries(day, 1000 * k);
    const { cycle } = await currentCycle(h.db, at(day));
    const q = cycleQuantities(await loadCycleInputs(h.db, cycle)); // as useToday reads it
    want.push([cycle.start, q.safeCents, cycle.left]);
    const v = await viewOf(h, day);
    got.push([v.target.start, v.target.leftCents, v.target.days]);
  }
  expect(got).toEqual(want);
});

test('already taken off: what Left to spend took in full and is still to pay before payday', async () => {
  const h = await home(); // the rent is paid
  await h.cost('Odido', 2700, 15);
  await h.cost('Netflix', 1200, 16, {}, '2026-10-13'); // paid early
  await h.cost('Opstal', 60000, 19, { cadence: 'yearly', dueMonth: 10, reserveSince: null }); // set aside for a year: Left to spend has only 50 of it
  await h.cost('Verzekering', 60000, 20, { cadence: 'yearly', dueMonth: 10 }); // since 1 October: 50, and the 550 that was not set aside
  await h.cost('Belasting', 9000, 21, { cadence: 'yearly', dueMonth: 10, reserveCents: 0 });
  await h.order(30000, '2026-10-22');
  await h.cost('Energie', 14500, 24); // 24 September has passed, 24 October is the next period's
  const { takenOff, leftCents } = (await viewOf(h, TODAY)).target;
  expect(takenOff).toEqual([{ label: 'Odido', amountCents: 2700 }, { label: 'Verzekering', amountCents: 55000 }, { label: 'Belasting', amountCents: 9000 }, { label: 'Klarna', amountCents: 30000 }]);
  // 3.000 less what is set aside (2 x 50), the bills whose day has passed or that are paid (the rent, Netflix, the energy of 24 September), and that list: 776
  expect(leftCents).toBe(300000 - 10000 - 101200 - 14500 - takenOff.reduce((sum, x) => sum + x.amountCents, 0));
});

test('a period that holds two days of one bill: Left to spend took it once, so it is named once', async () => {
  const h = await affordHome({ balance: 120000 });
  await setSetting(h.db, 'payday', 1);
  await h.paid('2026-10-01', '2026-10-30');
  await h.cost('Huur', 100000, 31, {}, '2026-09-30');
  const { target, money } = await viewOf(h, '2026-10-30'); // up to 30 November: the rent of 31 October and that of 30 November
  expect([target.end, target.leftCents, target.takenOff]).toEqual(['2026-11-30', 200000, [{ label: 'Huur', amountCents: 100000 }]]);
  expect(money?.payments.filter((p) => p.day <= target.end).map((p) => p.day)).toEqual(['2026-10-31', '2026-11-30']); // the accounts pay both
});

describe('the income of this period', () => {
  // The bank was read on the day itself: with an older balance nobody can say it (household 30).
  test('not in: only with a salary that was seen before, on or after its payday', async () => {
    const h = await home({ read: 0 });
    expect((await viewOf(h, '2026-10-23')).incomePendingCents).toBe(0); // the 24th is still to come
    expect((await viewOf(h, '2026-10-24')).incomePendingCents).toBe(300000);
    expect((await viewOf(h, '2026-10-28')).incomePendingCents).toBe(300000);
    await h.paid('2026-10-28');
    expect((await viewOf(h, '2026-10-28')).incomePendingCents).toBe(0);
  });
  // C-22: the bank ties every credit of the employer to the salary.
  test('a small payment of the employer is not the salary, and starts no period', async () => {
    const h = await home({ read: 0 });
    await h.paid('2026-10-24');
    await h.fromEmployer('2026-11-22', 8500);
    const on = async (day: string) => { const v = await viewOf(h, day); return [v.target.start, v.incomePendingCents]; };
    expect(await on('2026-11-22')).toEqual(['2026-10-24', 0]);
    expect(await on('2026-11-24')).toEqual(['2026-11-24', 300000]);
    await h.fromEmployer('2026-11-23', 150000); // half of it is
    expect(await on('2026-11-23')).toEqual(['2026-11-23', 0]);
  });
  test('typed by hand and never seen on the bank: nothing is said about it', async () => {
    expect((await viewOf(await affordHome({ balance: 1000 }), '2026-10-24')).incomePendingCents).toBe(0);
  });
  test('a payday of the 24th for a salary that comes on the 26th: Due still counts on it, so it is not missing', async () => {
    const h = await affordHome({ balance: 1000, salary: null, read: 0 });
    const id = await h.income({ dayOfMonth: 26 });
    await h.booked('2026-09-26', 300000, { incomeSourceId: id });
    expect((await viewOf(h, '2026-10-24')).incomePendingCents).toBe(0);
    expect((await viewOf(h, '2026-10-27')).incomePendingCents).toBe(300000);
  });
});

describe('the Buffer, the balance and the household', () => {
  test('the Buffer\'s own balance, or that of its bank account; a month of fixed costs without ended contracts and estimates', async () => {
    const h = await home();
    expect((await viewOf(h, TODAY)).buffer).toBeNull();
    await h.cost('Oud', 5000, 5, { endDate: '2026-10-01' });
    await h.cost('Potje', 120000, 5, { cadence: 'yearly', dueMonth: 6, merchantKey: 'provision:1', detectedJson: '{"origin":"provision"}' });
    await h.cost('Water', 3000, 5, { cadence: 'quarterly', dueMonth: 2 });
    const [{ id }] = await h.db.insert(goals).values({ label: 'Buffer', targetCents: 100000, monthlyContributionCents: 0, isBuffer: 1, manualBalanceCents: 45000 }).returning({ id: goals.id });
    expect((await viewOf(h, TODAY)).buffer).toEqual({ balanceCents: 45000, monthlyFixedCents: 101000 });
    const [{ id: c }] = await h.db.insert(bankConnections).values({ aspspName: 'ING', sessionIdRef: 's', validUntil: '2027-01-01', createdAt: 't' }).returning({ id: bankConnections.id });
    const [{ id: a }] = await h.db.insert(accounts).values({ provider: 'x', name: 'Spaar', role: 'savings', inBudget: 0, balanceCents: 96000, balanceAsOf: '2026-01-01', connectionId: c, createdAt: 't' }).returning({ id: accounts.id });
    await h.db.update(goals).set({ savingsAccountId: a }).where(eq(goals.id, id));
    const v = await viewOf(h, TODAY);
    expect([v.buffer?.balanceCents, v.balanceAsOf]).toEqual([96000, '2026-10-13']); // a savings account is not in the balance, nor is its date
  });
  test('the day of the oldest balance, a bank\'s instant as its day here', async () => {
    const h = await home();
    await h.db.insert(accounts).values({ provider: 'x', name: 'Bank', balanceCents: 1, balanceAsOf: '2026-10-11T22:30:00.000Z', createdAt: 't' });
    expect((await viewOf(h, TODAY)).balanceAsOf).toBe('2026-10-12');
  });
  test('an account of the budget without a balance is named, one of an unknown day makes the day unknown; an old one beside it still stops the answer (M-2, C-48)', async () => {
    for (const other of [{ balanceCents: null, balanceAsOf: '2026-10-13' }, { balanceCents: 500, balanceAsOf: null }]) {
      const h = await home();
      await h.db.insert(accounts).values({ provider: 'x', name: 'Bank', createdAt: 't', ...other });
      const v = await viewOf(h, TODAY);
      expect([v.money != null, v.balanceAsOf, v.noBalance]).toEqual(other.balanceCents == null ? [true, '2026-10-13', ['Bank']] : [true, null, []]);
      await h.db.insert(accounts).values({ provider: 'x', name: 'Oud', balanceCents: 1, balanceAsOf: '2026-09-01', createdAt: 't' });
      expect(affordView(await loadAffordFacts(h.db, at(TODAY)), null)).toEqual({ ready: false, missing: 'balance', balanceAsOf: '2026-09-01', account: 'Oud', bank: 'none', old: 1, total: 3 });
    }
  });
  // C-33: which account is old, and what to do about it. The bank's own name for a connection, for that is what is connected again, once its consent has ended (C-44).
  test('two accounts, one of them old: it is named; of a bank connection it is the bank', async () => {
    const h = await home();
    const [{ id }] = await h.db.insert(accounts).values({ provider: 'x', name: 'Rekening •••• 9012', balanceCents: 1, balanceAsOf: '2026-10-05', createdAt: 't' }).returning({ id: accounts.id });
    const old = { ready: false, missing: 'balance', balanceAsOf: '2026-10-05', account: 'Rekening •••• 9012', bank: 'none', old: 1, total: 2 };
    expect(await anyView(h, TODAY)).toEqual(old);
    const [{ id: c }] = await h.db.insert(bankConnections).values({ aspspName: 'bunq', sessionIdRef: 's', validUntil: '2026-10-05', createdAt: 't' }).returning({ id: bankConnections.id });
    await h.db.update(accounts).set({ connectionId: c }).where(eq(accounts.id, id));
    expect(await anyView(h, TODAY)).toEqual({ ...old, account: 'bunq', bank: 'ended' });
    for (const [status, validUntil, bank] of [['active', '2027-01-01', 'live'], ['error', '2027-01-01', 'live'], ['expired', '2027-01-01', 'ended'], ['revoked', '2027-01-01', 'ended']] as const) {
      await h.db.update(bankConnections).set({ status, validUntil }).where(eq(bankConnections.id, c));
      expect(await anyView(h, TODAY)).toEqual({ ...old, account: 'bunq', bank });
    }
    await h.db.update(accounts).set({ balanceAsOf: '2026-10-11T22:30:00.000Z' }).where(eq(accounts.id, id)); // read on the 12th here
    expect((await viewOf(h, TODAY)).since).toEqual({ day: '2026-10-12', cents: 6667, account: 'bunq', connected: true });
  });
  test('an account outside the budget says nothing about it', async () => {
    const h = await home();
    await h.db.insert(accounts).values({ provider: 'x', name: 'Spaar', inBudget: 0, balanceCents: 1, balanceAsOf: '2026-01-01', createdAt: 't' });
    expect((await viewOf(h, TODAY)).since).toBeNull();
  });
  test('who to share with: those who are there; your own income, else your salary', async () => {
    const h = await home();
    const split = async () => (await loadAffordFacts(h.db, at(TODAY))).split;
    expect(await split()).toBeNull();
    await h.share({ id: null, label: 'Internet', cents: 5000, dueDay: 2, payer: 'sa' });
    await h.db.update(shareMembers).set({ splitIncomeCents: 100000 }).where(eq(shareMembers.id, 'sa'));
    const s = await split();
    expect(s).toEqual({ me: 'me', members: [{ id: 'me', splitIncomeCents: 300000 }, { id: 'sa', splitIncomeCents: 100000 }] });
    expect(yourShare(12000, { mode: 'income' }, s)).toEqual({ cents: 9000, fellBack: false });
    await h.db.update(shareMembers).set({ splitIncomeCents: 250000 }).where(eq(shareMembers.id, 'me'));
    expect((await split())?.members[0].splitIncomeCents).toBe(250000);
    await h.db.update(shareMembers).set({ removedAt: '2026-10-01T00:00:00.000Z' }).where(eq(shareMembers.id, 'sa'));
    expect(await split()).toBeNull();
  });
});

test('a rent that you pay and share, not booked yet: the partner\'s half is missing too', async () => {
  const h = await affordHome({ balance: 400000 });
  await h.paid('2026-09-24');
  const id = await h.cost('Huur', 100000, 12);
  await h.share({ id, label: 'Huur', cents: 100000, dueDay: 12, payer: 'me' });
  const v = await viewOf(h, TODAY); // due on the 12th, today is the 14th
  expect(v.money?.openCents).toBe(50000);
  expect(v.beyondDue.slice(0, 2)).toMatchObject([{ day: TODAY, cents: 50000, returns: true }, { day: '2026-11-12', cents: 50000, returns: true }]);
});

// Clarity C6 keeps a month nobody knows unknown: such a bill has no day, so neither Due nor the money check can see it coming.
test('a yearly or quarterly cost without a month is named too; an estimate is no bill', async () => {
  const h = await home();
  await h.cost('Riool', 12000, 5, { cadence: 'yearly', dueMonth: null });
  await h.cost('Potje', 120000, 5, { cadence: 'yearly', dueMonth: null, merchantKey: 'provision:1', detectedJson: '{"origin":"provision"}' });
  expect((await viewOf(h, TODAY)).unknown).toEqual([{ label: 'Riool', day: null }]);
});

test('an open debt that gives no payment is named: no table, and no instalment or no day (M-1)', async () => {
  const h = await home();
  const debt = (label: string, d: Partial<typeof liabilities.$inferInsert>) => h.db.insert(liabilities).values({ label, provider: 'other', openingBalanceCents: 50000, currentBalanceCents: 50000, updatedAt: 't', ...d });
  await debt('Lening', {});
  await debt('Zonder dag', { instalmentCents: 5000 });
  await debt('Zonder bedrag', { dueDay: 5 });
  await debt('Compleet', { instalmentCents: 5000, dueDay: 5 });
  await debt('Afgelost', { currentBalanceCents: 0 });
  expect((await viewOf(h, TODAY)).unknown.map((x) => x.label)).toEqual(['Lening', 'Zonder dag', 'Zonder bedrag']);
});

test('what falls due with an amount nobody knows is named, up to the end of the period asked', async () => {
  const h = await home();
  await h.cost('Water', 0, 20);
  await h.cost('Gas', 0, 30);
  await h.db.insert(liabilities).values({ label: 'Riverty', provider: 'riverty', openingBalanceCents: 0, currentBalanceCents: 0, balanceSource: 'unknown', updatedAt: 't' });
  await h.groceries('2026-10-05', 100000);
  expect(await ask(h, TODAY, 100)).toMatchObject({ answer: 'yes', unknown: ['Water', 'Riverty'] });
  expect((await ask(h, TODAY, 100, { on: '2026-11-01' })).unknown).toEqual(['Water', 'Gas', 'Riverty']);
  // M-3: beside "Fits on 24 Oct" stands what falls due in the period of that day
  expect(await ask(h, TODAY, 66666)).toMatchObject({ answer: 'notYet', fitsOn: '2026-10-24', unknown: ['Water', 'Gas', 'Riverty'] });
});

test('ten statements, one more than Due, and nothing of the bank leaves with the facts', async () => {
  const h: AffordHome = await home();
  const orig = h.raw.prepare.bind(h.raw);
  let n = 0;
  (h.raw as unknown as { prepare: (q: string) => unknown }).prepare = (q: string) => { n++; return orig(q); };
  const f = await loadAffordFacts(h.db, at(TODAY));
  expect(n).toBe(10);
  expect(JSON.stringify(f)).not.toMatch(/NL00TEST/);
});

describe('what is held back beyond Due has a kind, a name and its own day', () => {
  const held = async (h: AffordHome, day = TODAY) => (await viewOf(h, day)).beyondDue.filter((x) => x.day <= '2026-10-23');
  test('the rest of a bill that you pay, on its day; of one that is late, the day it was due', async () => {
    const h = await home();
    const water = await h.cost('Water', 24000, 20), gas = await h.cost('Gas', 10000, 11);
    await h.share({ id: water, label: 'Water', cents: 24000, dueDay: 20, payer: 'me' });
    await h.share({ id: gas, label: 'Gas', cents: 10000, dueDay: 11, payer: 'me' });
    expect(await held(h)).toEqual([
      { day: TODAY, cents: 5000, returns: true, kind: 'shared', name: 'Gas', on: '2026-10-11', wholeCents: 10000 },
      { day: '2026-10-20', cents: 12000, returns: true, kind: 'shared', name: 'Water', on: '2026-10-20', wholeCents: 24000 },
    ]);
  });
  test('a cost typed by hand, what you owe, rows that are newer than the balance; not an income that came early: Due knows it', async () => {
    const h = await affordHome({ balance: 120000, asOf: '2026-10-11' });
    await h.paid('2026-09-24');
    await h.cost('Huur', 100000, 12, { merchantKey: null });
    await h.share({ id: null, label: 'Internet', cents: 5000, dueDay: 2, payer: 'sa' });
    await h.groceries('2026-10-13', 3000);
    const extra = await h.income({ label: 'Bijbaan', amountCents: 20000, dayOfMonth: 18, isPrimary: 0 });
    await h.booked('2026-10-13', 20000, { incomeSourceId: extra });
    expect((await viewOf(h, TODAY)).money!.received).toContainEqual({ incomeId: extra, until: '2026-10-23' });
    expect(await held(h)).toEqual([
      { day: TODAY, cents: 100000, returns: false, kind: 'unseen', name: 'Huur', on: '2026-10-12' },
      { day: TODAY, cents: 2500, returns: false, kind: 'owed', name: 'sa' },
      { day: TODAY, cents: -17000, returns: false, kind: 'booked' },
    ]);
  });
  test('the answer has them when the accounts are short: what counts by the lowest day, the largest first', async () => {
    const h = await affordHome({ balance: 100000 });
    await h.paid('2026-09-24');
    await h.cost('Huur', 90000, 12, { merchantKey: null });
    const water = await h.cost('Water', 24000, 20);
    await h.share({ id: water, label: 'Water', cents: 24000, dueDay: 20, payer: 'me' });
    const r = await ask(h, TODAY, 5000);
    expect(r.reason).toBe('short');
    expect(r.heldBack).toEqual([
      { day: TODAY, cents: 90000, returns: false, kind: 'unseen', name: 'Huur', on: '2026-10-12' },
      { day: '2026-10-20', cents: 12000, returns: true, kind: 'shared', name: 'Water', on: '2026-10-20', wholeCents: 24000 },
    ]);
    expect((await ask(await home(), TODAY, 100)).heldBack).toEqual([]);
  });
});
