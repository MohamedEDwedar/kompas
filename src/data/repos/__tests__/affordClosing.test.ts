import { accounts, goals } from '@/data/schema';
import type { Cycle } from '@/engine/cycle';
import { owedOn } from '@/engine/agendaPayments';
import { instalmentsDue, type LiabilityFacts } from '@/engine/outstanding';
import { affordHome, ask, viewOf } from '@/test-utils/affordHome';

// Where "Can I afford it?" (Clarity C7) and part three of the known problems meet. Most of it gave no git conflict: the notes are in docs/DECISIONS.md, 26 Dec 2026.

describe('a salary that is not booked yet: Due counts on it, a yes never does (note 1)', () => {
  // Saturday 24 October. Last month's salary was booked, this one is not. 100 on the account, rent 1.000 on the 1st.
  test.each(['2026-10-24', '2026-10-26'])('on %s a purchase that needs it is not yet, without a date', async (day) => {
    const h = await affordHome({ balance: 10000, asOf: '2026-10-23' });
    await h.paid('2026-09-24');
    await h.cost('Huur', 100000, 1, {}, '2026-10-01');
    expect(await ask(h, day, 50000)).toMatchObject({ answer: 'notYet', reason: 'income_not_in', fitsOn: null });
    expect((await viewOf(h, day)).incomePendingCents).toBe(300000);
  });
});

describe('savings that were moved with an early salary, beside a saving plan (note 2)', () => {
  // The salary of 24 December came on the 16th; 200 for the Buffer and 100 for Rome went to savings with it, as in the period before.
  const home = async (balance: number, rent: number) => {
    const h = await affordHome({ balance, asOf: '2026-12-17' });
    await h.paid('2026-10-24', '2026-11-24', '2026-12-16');
    await h.cost('Huur', rent, 1, {}, '2026-12-01');
    await h.db.insert(goals).values([{ label: 'Buffer', targetCents: 900000, monthlyContributionCents: 20000, isBuffer: 1, active: 1 }, { label: 'Rome', targetCents: 60000, monthlyContributionCents: 10000, startsOn: '2026-11-24', deadline: '2027-04-24', active: 1 }]);
    await h.db.insert(accounts).values({ provider: 'x', name: 'Spaar', role: 'savings', iban: 'NL00SPAR0000000009', inBudget: 0, createdAt: 't' });
    for (const day of ['2026-11-25', '2026-12-17']) await h.booked(day, -30000, { counterpartyIban: 'NL00SPAR0000000009' });
    return h;
  };
  test.each(['2026-12-18', '2026-12-24'])('on %s nothing of it is asked for again, nor held back for the plan', async (day) => {
    const v = await viewOf(await home(300000, 230000), day);
    expect(v.money!.savings.filter((x) => x.day <= '2026-12-24')).toEqual([]);
    expect(v.money!.savings.filter((x) => x.day === '2027-01-24').map((x) => x.cents)).toEqual([20000, 10000]); // the payday after it is asked for in full
  });
  test('the thing of the plan itself frees only what is still there, to the cent', async () => {
    // Until 24 December 1.700 is left to spend. Then 600 for Rome, the rent of 1.000, and 1.700 less the 400 that was not put aside: 4.600 in all.
    const buys = async (balance: number) => {
      const h = await home(balance, 100000), [saving] = (await viewOf(h, '2026-12-18')).plans;
      return (await ask(h, '2026-12-18', 60000, { on: '2026-12-24', saving })).answer;
    };
    expect(await buys(460000)).toBe('yes');
    expect(await buys(459999)).not.toBe('yes');
  });
  test.each(['2026-12-18', '2026-12-24'])('on %s: a plan that starts on that payday has its first part, moved with the early salary', async (day) => {
    const h = await affordHome({ balance: 300000, asOf: '2026-12-17' });
    await h.paid('2026-10-24', '2026-11-24', '2026-12-16');
    await h.db.insert(goals).values({ label: 'Rome', targetCents: 60000, monthlyContributionCents: 10000, startsOn: '2026-12-24', deadline: '2027-05-24', active: 1 });
    await h.booked('2026-12-17', -10000, { categoryId: h.cat.sparen });
    expect((await viewOf(h, day)).money!.savings.filter((x) => x.day <= '2026-12-24')).toEqual([]);
  });
  test('a plan does not take the savings of the period before it for its own', async () => {
    // The salary came on its day. What went to savings five days before that is not of the plan that starts then.
    const h = await affordHome({ balance: 300000, asOf: '2026-11-25' });
    await h.paid('2026-10-24', '2026-11-24');
    await h.db.insert(goals).values({ label: 'Rome', targetCents: 60000, monthlyContributionCents: 10000, startsOn: '2026-11-24', deadline: '2027-04-24', active: 1 });
    await h.booked('2026-11-19', -10000, { categoryId: h.cat.sparen });
    expect((await viewOf(h, '2026-11-26')).money!.savings[0]).toMatchObject({ day: '2026-11-26', cents: 10000, name: 'Rome' });
  });
});

describe('payday 31 and a rent on the 30th: 31 Jan to 27 Feb has none, 28 Feb to 30 Mar has two (K-13)', () => {
  const home = async (balance: number, ...paid: string[]) => {
    const h = await affordHome({ payday: 31, balance, salary: null });
    const incomeSourceId = await h.income({ dayOfMonth: 31 });
    for (const day of paid) await h.booked(day, 300000, { incomeSourceId });
    return h;
  };
  // On 15 January 1.000 is left. 2.000 - 1.000 rent - 1.000 = 0; + 3.000 - 1.400 - 1.600 = 0 on 27 February; + 3.000 - 2.000 rent - 1.000 = 0 on 30 March.
  test('the period before two bills: a yes only when the money for both stays (C-69)', async () => {
    const on = async (balance: number) => {
      const h = await home(balance, '2026-12-31');
      await h.cost('Huur', 100000, 30, {}, '2026-12-30');
      await h.groceries('2027-01-05', 100000);
      return ask(h, '2027-01-15', 140000, { on: '2027-01-31' });
    };
    expect(await on(200000)).toMatchObject({ answer: 'yes', laterShort: null });
    expect((await on(199999)).answer).not.toBe('yes');
  });
  test('both bills stand under what is taken off already (note 5)', async () => {
    const h = await home(400000, '2027-01-31', '2027-02-28');
    await h.cost('Huur', 100000, 30, {}, '2027-01-30');
    expect((await ask(h, '2027-02-28', 1000)).takenOff).toEqual([{ label: 'Huur', amountCents: 100000 }, { label: 'Huur', amountCents: 100000 }]);
  });
});

test('the accounts are short and savings are still to be moved: the answer names them (C-60)', async () => {
  // 1.000 there; 2.800 is left to spend of which this takes 500, and 200 has yet to go to the Buffer.
  const h = await affordHome({ balance: 100000 });
  await h.paid('2026-09-24');
  await h.db.insert(goals).values({ label: 'Buffer', targetCents: 900000, monthlyContributionCents: 20000, isBuffer: 1, active: 1 });
  expect((await ask(h, '2026-10-14', 50000)).heldBack).toEqual([{ day: '2026-10-14', cents: 20000, returns: false, kind: 'savings' }]);
});

test('the last part of a loan that is debited on its day: the next one is still to be paid (note 3, N-3)', () => {
  const next: Cycle = { start: '2026-10-24', end: '2026-11-23', days: 31, elapsed: 1, left: 31, nextPayday: '2026-11-24' };
  const loan = (lastPaid: string | null): LiabilityFacts[] => [{ id: 1, label: 'Lening', balanceKnown: true, balanceCents: 30000, instalmentCents: 30000, dueDay: 5, lastPaid, schedule: [] }];
  expect(instalmentsDue(owedOn(loan('2026-10-05'), '2026-10-05', next.start), next).map((x) => [x.date, x.amountCents])).toEqual([['2026-11-05', 30000]]);
  expect(instalmentsDue(owedOn(loan(null), '2026-10-05', next.start), next)).toEqual([]); // not debited yet: this part is the last one
});
