import { eq } from 'drizzle-orm';
import { accounts, goals, liabilities } from '@/data/schema';
import { affordHome, ask, at, viewOf, type AffordHome } from '@/test-utils/affordHome';
import { loadDue } from '../payments';

jest.mock('@/lib/clock', () => ({ ...jest.requireActual('@/lib/clock'), getClock: () => () => new Date('2027-01-10T12:00:00Z') }));

// What Due takes off by itself (savings to be moved, an income that came early, every period at its own pace, what a saving plan puts aside), "Can I afford it?"
// does not take off again, and it forgets none of it. Each household has exactly enough: with one cent less it is one cent short on the last evening.
// Payday 24, salary 3.000. Euros in the sums, cents in the code. `ask` also holds every row of Due against what the money check reads.
const TODAY = '2026-10-14';
/** Due's rows with an amount: what is left after each. */
const rows = async (h: AffordHome, day: string) => (await loadDue(h.db, at(day))).items.flatMap((x) => (x.leftAfterCents == null ? [] : [[x.day, x.leftAfterCents]]));
type Asked = [day: string, cents: number, on?: string];
/** With `cents` on the account the answer is yes; with one less the last evening of the period, `end`, is one cent short. */
async function exactly(house: (balance: number) => Promise<AffordHome>, balance: number, [day, cents, on]: Asked, end: string) {
  const h = await house(balance);
  expect(await ask(h, day, cents, { on })).toMatchObject({ answer: 'yes', short: null });
  expect((await viewOf(h, day, on)).beyondDue).toEqual([]);
  expect(await ask(await house(balance - 1), day, cents, { on })).toMatchObject({ reason: 'short', short: { day: end, cents: 1, mostCents: 1, beyondDueCents: 0 } });
}

describe('the salary came on 22 December, two days early: the 23rd falls twice, now and on 23 January', () => {
  const house = async (balance: number) => {
    const h = await affordHome({ balance, read: 0 });
    await h.paid('2026-11-24', '2026-12-22');
    await h.cost('Huur', 100000, 23, {}, '2026-11-23');
    return h;
  };
  test('the rent of 1.000', async () => {
    // 33 days. Left to spend takes one rent, 2.000 left: that of tomorrow was the period's before, whose money is still there. Both are to be paid, and the 24th brings nothing.
    const h = await house(400000), v = await viewOf(h, '2026-12-22');
    expect([v.target.end, v.target.leftCents, v.target.takenOff]).toEqual(['2027-01-23', 200000, [{ label: 'Huur', amountCents: 100000 }]]);
    // 4.000 - 1.000 - 60,61 on the 23rd; 4.000 - 2.000 - 32 x 60,61 a month later.
    expect(await rows(h, '2026-12-22')).toEqual([['2026-12-23', 293939], ['2027-01-23', 6048]]);
    await exactly(house, 400000, ['2026-12-22', 90000], '2027-01-23'); // 4.000 - 900 - 2.000 - 1.100 = 0
  });
  test('and the 50 of a loan without a table: once off Left to spend and once in the sum, twice off the account', async () => {
    const h = await house(410000);
    await h.db.insert(liabilities).values({ label: 'Lening', provider: 'other', openingBalanceCents: 50000, currentBalanceCents: 50000, instalmentCents: 5000, dueDay: 23, updatedAt: 't' });
    expect((await viewOf(h, '2026-12-22')).target).toMatchObject({ leftCents: 195000, takenOff: [{ label: 'Huur', amountCents: 100000 }, { label: 'Lening', amountCents: 5000 }] });
    // 1.950 / 33 = 59,09. The rent, then the loan, on both days.
    expect(await rows(h, '2026-12-22')).toEqual([['2026-12-23', 304091], ['2026-12-23', 299091], ['2027-01-23', 410000 - 205000 - 32 * 5909], ['2027-01-23', 410000 - 210000 - 32 * 5909]]);
  });
});

describe('a loan of 300 a month whose last part is on 5 November (C-67)', () => {
  // Left 3.000 - 1.000 - 300 - 700 = 1.000 for 10 days. November has 1.700, and every period after it 2.000: there is no loan any more.
  const house = async (balance: number) => {
    const h = await affordHome({ balance });
    await h.paid('2026-09-24');
    await h.cost('Huur', 100000, 1, {}, '2026-10-01');
    await h.groceries('2026-10-05', 70000);
    await h.loan(30000, 30000, 5);
    return h;
  };
  test('a later period has what it does not pay any more, on Due too', async () => {
    const h = await house(100000);
    expect((await viewOf(h, TODAY)).periods.slice(0, 5).map((p) => p.leftCents)).toEqual([100000, 170000, 200000, 200000, 200000]);
    // 1.700 / 31 = 54,84 a day; from 24 November 2.000 / 30 = 66,67.
    expect(await rows(h, TODAY)).toEqual([['2026-11-01', 200000 - 8 * 5484], ['2026-11-05', 170000 - 12 * 5484], ['2026-12-01', 153327]]);
  });
  test('900 on 24 November: 1.100 of 2.000 stays', async () => {
    await exactly(house, 100000, [TODAY, 90000, '2026-11-24'], '2026-12-23');
  });
  test('a shared sofa of 1.380, 690 yours, on 24 January: 690 short, for November and December leave nothing over', async () => {
    // 0 + 3.000 - 1.000 - 1.380 - 1.310 = -690
    expect(await ask(await house(100000), TODAY, 69000, { fullCents: 138000, on: '2027-01-24' })).toMatchObject({ reason: 'short', sum: { leftCents: 200000, remainingCents: 131000 }, short: { mostCents: 69000, mostDay: '2027-02-23' } });
    expect((await ask(await house(169000), TODAY, 69000, { fullCents: 138000, on: '2027-01-24' })).answer).toBe('yes');
  });
  test('the last part is what is left of it: 100 in December', async () => {
    const h = await house(100000);
    await h.db.update(liabilities).set({ currentBalanceCents: 40000 });
    expect((await viewOf(h, TODAY)).periods.slice(0, 4).map((p) => p.leftCents)).toEqual([100000, 170000, 190000, 200000]);
  });
});

describe('the Buffer asks for 200 a period', () => {
  const house = (moved = 0) => async (balance: number) => {
    const h = await affordHome({ balance });
    await h.paid('2026-09-24');
    await h.cost('Huur', 100000, 1, {}, '2026-10-01');
    await h.groceries('2026-10-05', 80000);
    await h.db.insert(goals).values({ label: 'Buffer', targetCents: 500000, monthlyContributionCents: 20000, isBuffer: 1, active: 1 });
    if (moved) await h.booked('2026-10-06', -moved, { categoryId: h.cat.sparen });
    return h;
  };
  // Left 3.000 - 1.000 - 200 - 800 = 1.000 for 10 days.
  test('not moved yet: the 200 is on the account and not there for the thing', async () => {
    // 1 November: 1.200 - 200 - 1.000 + 3.000 - 200 - 1.000 - 8 x 58,06 (1.800 / 31).
    expect(await rows(await house()(120000), TODAY)).toEqual([['2026-11-01', 133552], ['2026-12-01', 180000 - 31 * 5806 + 180000 - 7 * 6000]]);
    await exactly(house(), 120000, [TODAY, 40000], '2026-10-23'); // 1.200 - 200 - 400 - 600 = 0
  });
  test('moved: it does not come off again', async () => {
    await exactly(house(20000), 100000, [TODAY, 40000], '2026-10-23');
  });
  test('half of it moved: the other half', async () => {
    await exactly(house(10000), 110000, [TODAY, 40000], '2026-10-23');
  });
  test('asked for the next period: that payday asks for the 200 again', async () => {
    await exactly(house(20000), 100000, [TODAY, 80000, '2026-10-24'], '2026-11-23'); // 0 + 3.000 - 200 - 1.000 - 800 - 1.000 = 0
  });
  describe('moving it between two accounts that count changes nothing (C-68)', () => {
    const savings = async (h: AffordHome, inBudget: 0 | 1) => (await h.db.insert(accounts).values({ provider: 'x', name: 'Spaar', role: 'savings', iban: 'NL00SPAR0000000009', inBudget, createdAt: 't' }).returning({ id: accounts.id }))[0].id;
    test('1.000 on the two together: 400 is 200 short, moved or not', async () => {
      const h = await house()(100000);
      await savings(h, 1);
      const before = await rows(h, TODAY);
      expect(await ask(h, TODAY, 40000)).toMatchObject({ reason: 'short', short: { mostCents: 20000 } });
      await h.booked('2026-10-06', -20000, { counterpartyIban: 'NL00SPAR0000000009' });
      expect(await rows(h, TODAY)).toEqual(before);
      expect(await ask(h, TODAY, 40000)).toMatchObject({ reason: 'short', short: { mostCents: 20000 } });
    });
    test('to one that does not count it is gone', async () => {
      const h = await house()(100000);
      await savings(h, 0);
      await h.booked('2026-10-06', -20000, { counterpartyIban: 'NL00SPAR0000000009' });
      expect((await ask(h, TODAY, 40000)).answer).toBe('yes');
    });
    test('from one savings account to another is not moved to savings', async () => {
      const h = await house()(100000), id = await savings(h, 0);
      await h.db.insert(accounts).values({ provider: 'x', name: 'Spaar 2', role: 'savings', iban: 'NL00SPAR0000000010', inBudget: 0, createdAt: 't' });
      await h.booked('2026-10-06', -20000, { accountId: id, counterpartyIban: 'NL00SPAR0000000010' });
      expect(await ask(h, TODAY, 40000)).toMatchObject({ reason: 'short', short: { mostCents: 20000 } });
    });
    test('filed under Savings without an account number, and it came in on an account that counts: still there', async () => {
      const h = await house()(100000), id = await savings(h, 1);
      await h.booked('2026-10-12', -20000, { categoryId: h.cat.sparen });
      expect((await ask(h, TODAY, 40000)).answer).toBe('yes'); // nobody knows where it went: gone
      await h.booked('2026-10-13', 20000, { accountId: id, categoryId: h.cat.sparen });
      expect(await ask(h, TODAY, 40000)).toMatchObject({ reason: 'short', short: { mostCents: 20000 } });
    });
  });
});

test('a course of 310 that ends in the next period: every period has its own amount per day', async () => {
  const house = async (balance: number) => {
    const h = await affordHome({ balance });
    await h.paid('2026-09-24');
    await h.cost('Huur', 100000, 1, {}, '2026-10-01');
    await h.cost('Cursus', 31000, 5, { endDate: '2026-11-30' }, '2026-10-05');
    await h.groceries('2026-10-07', 69000);
    return h;
  };
  // Left 3.000 - 1.310 - 690 = 1.000. Then 1.690 for 31 days, 54,52 a day; from 24 November 2.000 for 30 days, 66,67.
  expect(await rows(await house(100000), TODAY)).toEqual([
    ['2026-11-01', 200000 - 8 * 5452], ['2026-11-05', 200000 - 31000 - 12 * 5452], ['2026-12-01', 169000 - 31 * 5452 + 200000 - 7 * 6667],
  ]);
  await exactly(house, 100000, [TODAY, 90000, '2026-11-24'], '2026-12-23'); // 0; + 3.000 - 1.310 - 1.690 = 0; + 3.000 - 1.000 - 900 - 1.100 = 0
});

describe('a yearly bill of 1.200, set aside since 1 October', () => {
  const house = (spent: number, dueDay: number, dueMonth: number) => async (balance: number) => {
    const h = await affordHome({ balance });
    await h.paid('2026-09-24');
    await h.cost('Huur', 100000, 1, {}, '2026-10-01');
    await h.cost('Gemeente', 120000, dueDay, { cadence: 'yearly', dueMonth });
    await h.groceries('2026-10-05', spent);
    return h;
  };
  test('in this period: 100 is set aside and 1.100 comes off Left to spend, the bank takes 1.200 once', async () => {
    // Left 3.000 - 1.000 - 100 - 1.100 - 300 = 500 for 10 days. Usually 1.900 / 30 = 63,33: 316,65 must stay.
    const h = await house(30000, 20, 10)(170000);
    expect((await viewOf(h, TODAY)).target).toMatchObject({ leftCents: 50000, takenOff: [{ label: 'Gemeente', amountCents: 110000 }] });
    expect((await rows(h, TODAY))[0]).toEqual(['2026-10-20', 170000 - 120000 - 6 * 5000]);
    await exactly(house(30000, 20, 10), 170000, [TODAY, 18000], '2026-10-23'); // 1.700 - 1.200 - 180 - 320 = 0
  });
  test('in the next one: 200 is set aside by then, and 1.000 comes off that period', async () => {
    // Left 3.000 - 1.000 - 100 - 900 = 1.000, then 900 for 31 days, 29,03 a day. The 100 of this period stays on the account.
    expect((await rows(await house(90000, 5, 11)(110000), TODAY)).slice(0, 2)).toEqual([['2026-11-01', 210000 - 8 * 2903], ['2026-11-05', 210000 - 120000 - 12 * 2903]]);
    await exactly(house(90000, 5, 11), 110000, [TODAY, 2900, '2026-10-24'], '2026-11-23'); // 100 + 3.000 - 1.000 - 1.200 - 29 - 871 = 0
  });
});

test('the salary came six days early, on Friday 18 December: payday does not bring it again', async () => {
  const house = async (balance: number) => {
    const h = await affordHome({ balance });
    await h.paid('2026-11-24', '2026-12-18');
    await h.cost('Huur', 100000, 1, {}, '2026-12-01');
    await h.groceries('2026-12-05', 150000);
    return h;
  };
  // Saturday the 19th: 500 left for 5 days. 3.500 - 500 - 1.000 - 8 x 64,52 (2.000 / 31) on 1 January.
  expect((await rows(await house(350000), '2026-12-19'))[0]).toEqual(['2027-01-01', 200000 - 8 * 6452]);
  await exactly(house, 350000, ['2026-12-19', 90000, '2026-12-28'], '2027-01-23'); // 3.500 - 500 - 1.000 - 900 - 1.100 = 0
});

describe('a saving plan of 200 a period since 24 October, beside the 100 of the Buffer (P-5, C6 M-3)', () => {
  // Tuesday 24 November, the second period of the plan, the bank read this morning. Rent 2.300: 3.000 - 2.300 - 100 - 200 = 400 left for 30 days, 13,33 a day.
  const house = (...moved: [day: string, cents: number][]) => async (balance: number) => {
    const h = await affordHome({ balance, read: 0 });
    await h.paid('2026-10-24', '2026-11-24');
    await h.cost('Huur', 230000, 1, {}, '2026-11-01');
    await h.db.insert(goals).values([{ label: 'Buffer', targetCents: 500000, monthlyContributionCents: 10000, isBuffer: 1, active: 1 },
      { label: 'Rome', targetCents: 120000, monthlyContributionCents: 20000, startsOn: '2026-10-24', deadline: '2027-03-24', isBuffer: 0, active: 1 }]);
    for (const [day, cents] of moved) await h.booked(day, -cents, { categoryId: h.cat.sparen });
    return h;
  };
  // Asked for by now: 100 and 200 in October, 100 and 200 today. `on`: what of it is still on the account, but for the Buffer's 100 of October, which nobody asks for again.
  test.each<[string, [string, number][], number]>([
    ['nothing of today\'s, the Buffer\'s of October', [['2026-10-25', 10000]], 50000],
    ['nothing at all', [], 50000],
    ['all of October', [['2026-10-25', 30000]], 30000],
    ['all of October and 40 today: 60 for the Buffer, 200 for Rome', [['2026-10-25', 30000], ['2026-11-24', 4000]], 26000],
    ['all of October and the Buffer\'s today', [['2026-10-25', 30000], ['2026-11-24', 10000]], 20000],
    ['everything', [['2026-10-25', 30000], ['2026-11-24', 30000]], 0],
  ])('moved to savings: %s', async (_name, moved, on) => {
    const balance = on + 230000 + 40000, h = await house(...moved)(balance);
    // 1 December: 400 less 7 days. 1 January: 400 less 30 x 13,33 = 0,10; + 3.000 - 300 - 2.300 - 8 x 12,90 (400 / 31).
    expect(await rows(h, '2026-11-24')).toEqual([['2026-12-01', 40000 - 7 * 1333], ['2027-01-01', 10 + 40000 - 8 * 1290]]);
    await exactly(house(...moved), balance, ['2026-11-24', 1300], '2026-12-23');
  });
  test('moved to a savings account that counts in the budget: it is still in the balance, so the plan\'s money is not gone, nor the Buffer\'s', async () => {
    // 300 of October, or those of today too: gone, or still there. All of it moved between accounts that count needs 3.200, as when nothing is.
    for (const [inBudget, days, on] of [[0, ['2026-10-25'], 30000], [1, ['2026-10-25'], 50000], [0, ['2026-10-25', '2026-11-24'], 0], [1, ['2026-10-25', '2026-11-24'], 50000]] as const) {
      const moved = async (balance: number) => {
        const h = await house()(balance);
        await h.db.insert(accounts).values({ provider: 'x', name: 'Spaar', role: 'savings', iban: 'NL00SPAR0000000009', inBudget, createdAt: 't' });
        for (const day of days) await h.booked(day, -30000, { counterpartyIban: 'NL00SPAR0000000009' });
        return h;
      };
      expect([inBudget, days, (await rows(await moved(on + 270000), '2026-11-24'))[0]]).toEqual([inBudget, days, ['2026-12-01', 40000 - 7 * 1333]]);
      await exactly(moved, on + 270000, ['2026-11-24', 1300], '2026-12-23');
    }
  });
  test('stopped, it holds nothing back: what was put aside is free again on Due as well', async () => {
    const h = await house(['2026-10-25', 10000])(320000);
    await h.db.update(goals).set({ active: 0, deadline: '2026-11-23' }).where(eq(goals.label, 'Rome'));
    // Left 600 for 30 days: 20 a day. 3.200 - 100 (the Buffer) - 2.300 - 7 x 20.
    expect((await rows(h, '2026-11-24'))[0]).toEqual(['2026-12-01', 80000 - 14000]);
  });
});
