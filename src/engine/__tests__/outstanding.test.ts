import { addDays } from '@/lib/dateMath';
import { cycleFor } from '../cycle';
import { allRefunded, deriveRemaining, instalmentsDue, scheduleOf, tableAsOrdered, yourParts, type LiabilityFacts, type OwedOrder, type Payment, type RefundedOrder } from '../outstanding';

const cycle = cycleFor(24, new Date('2026-09-27T12:00:00+02:00'), []);
const l = (o: Partial<LiabilityFacts>): LiabilityFacts => ({ id: 1, label: 'Klarna', balanceKnown: true, balanceCents: 10300, instalmentCents: null, dueDay: null, schedule: [], ...o });
const s = (merchant: string, due: string, amountCents: number) => ({ merchant, due, amountCents });
const paid = (amountCents: number, day = '2026-09-10') => [{ day, amountCents }];

test('the cycle these tests use is 24 Sep – 23 Oct', () => {
  expect([cycle.start, cycle.end]).toEqual(['2026-09-24', '2026-10-23']);
});

test('payments go to the oldest purchase first; the balance never goes below zero', () => {
  const ps = [{ id: 2, amountCents: 5000, createdAt: '2026-09-05T10:00:00Z' }, { id: 1, amountCents: 10000, createdAt: '2026-08-01T10:00:00Z' }];
  expect(deriveRemaining(ps, paid(12000))).toEqual({ remaining: new Map([[1, 0], [2, 3000]]), balanceCents: 3000 });
  expect(deriveRemaining(ps, []).balanceCents).toBe(15000);
  expect(deriveRemaining(ps, paid(99999))).toEqual({ remaining: new Map([[1, 0], [2, 0]]), balanceCents: 0 });
  expect(deriveRemaining([], paid(500))).toEqual({ remaining: new Map(), balanceCents: 0 });
});

test('a schedule is the mail\'s table, else the plan\'s', () => {
  expect(scheduleOf({ amountCents: 10300, plan: 'in_3', firstDue: '2026-09-11', scheduleJson: '[{"due":"2026-09-20","amountCents":5000},{"due":"2026-10-20","amountCents":5300}]' })).toEqual([{ due: '2026-09-20', amountCents: 5000 }, { due: '2026-10-20', amountCents: 5300 }]);
  expect(scheduleOf({ amountCents: 10300, plan: 'in_3', firstDue: '2026-09-11', scheduleJson: null })).toEqual([{ due: '2026-09-11', amountCents: 3434 }, { due: '2026-10-11', amountCents: 3433 }, { due: '2026-11-10', amountCents: 3433 }]);
  expect(scheduleOf({ amountCents: 20600, plan: 'pay_later_30', firstDue: '2026-09-28', scheduleJson: null })).toEqual([{ due: '2026-09-28', amountCents: 20600 }]);
  expect(scheduleOf({ amountCents: 90000, plan: 'financing', firstDue: null, scheduleJson: null })).toEqual([]);
  expect(scheduleOf({ amountCents: 1000, plan: 'in_3', firstDue: null, scheduleJson: '[]' })).toEqual([]);
});

test('instalments due: the ones inside the cycle, the first and last day included, none outside', () => {
  const facts = [l({ schedule: [s('a', '2026-09-23', 100), s('b', '2026-09-24', 200), s('c', '2026-10-23', 300), s('d', '2026-10-24', 400)] })];
  expect(instalmentsDue(facts, cycle).map((i) => [i.label, i.date, i.amountCents])).toEqual([['Klarna · b', '2026-09-24', 200], ['Klarna · c', '2026-10-23', 300]]);
});

test('without a schedule the learned instalment counts on its due day while something is owed (or unknown); a day past the month\'s end falls on its last day', () => {
  expect(instalmentsDue([l({ instalmentCents: 5000, dueDay: 5 })], cycle).map((i) => [i.date, i.amountCents])).toEqual([['2026-10-05', 5000]]);
  expect(instalmentsDue([l({ instalmentCents: 5000, dueDay: 31 })], cycle).map((i) => i.date)).toEqual(['2026-09-30']);
  expect(instalmentsDue([l({ instalmentCents: 5000, dueDay: 5, balanceCents: 0 })], cycle)).toEqual([]);                    // paid off
  expect(instalmentsDue([l({ instalmentCents: 5000, dueDay: 5, balanceKnown: false, balanceCents: 0 })], cycle)).toHaveLength(1); // balance unknown: still counts
  expect(instalmentsDue([l({ instalmentCents: null, dueDay: 5 })], cycle)).toEqual([]);                                    // amount not learned yet
  expect(instalmentsDue([l({ instalmentCents: 5000, dueDay: null })], cycle)).toEqual([]);
});

test('a purchase table that has ended gives nothing, also while a balance and a learned instalment remain', () => {
  const ended = l({ instalmentCents: 5000, dueDay: 5, schedule: [s('a', '2026-08-23', 5000), s('a', '2026-09-23', 5000)] });
  expect(instalmentsDue([ended], cycle)).toEqual([]);
});

test('a schedule wins over the learned instalment (the same money is never counted twice) and results are ordered by date', () => {
  const facts = [l({ id: 1, instalmentCents: 9999, dueDay: 5, schedule: [s('x', '2026-10-05', 300)] }), l({ id: 2, label: 'Riverty', instalmentCents: 100, dueDay: 1 })];
  expect(instalmentsDue(facts, cycle).map((i) => [i.label, i.date, i.amountCents])).toEqual([['Riverty', '2026-10-01', 100], ['Klarna · x', '2026-10-05', 300]]);
});

// Which order a payment paid (25 Dec 2026). The mail and the bank side of it: integrations/liabilities/__tests__/refundPaid.test.ts.
describe('dividing payments over orders', () => {
  const at = '2026-11-20T10:00:00Z';
  const later = (day: string, amountCents: number, id: number): OwedOrder => ({ id, amountCents, createdAt: at, day, table: tableAsOrdered(amountCents, null, day) });
  const inThree = (day: string, amountCents: number, id: number): OwedOrder => ({ ...later(day, amountCents, id), table: tableAsOrdered(amountCents, '{"plan":"pay_in_3","instalments":[]}', day) });
  const left = (orders: OwedOrder[], payments: Payment[], refunded: RefundedOrder[] = []) => Object.fromEntries(deriveRemaining(orders, payments, refunded).remaining);

  test('without refunds the payments pay the most they can, on whatever days they and the orders fall', () => {
    let seed = 7;
    const rnd = (n: number) => { // mulberry32
      seed = (seed + 0x6d2b79f5) | 0;
      let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) % n;
    };
    const sum = (xs: number[]) => xs.reduce((a, x) => a + x, 0);
    for (let run = 0; run < 1000; run++) {
      const orders = Array.from({ length: 1 + rnd(5) }, (_, i) => (rnd(2) ? later : inThree)(addDays('2026-01-10', rnd(200)), 100 + rnd(20000), i + 1));
      // Half of them pay exactly an instalment, or a cent more or less.
      const parts = orders.flatMap((o) => o.table!.map((x) => x.amountCents));
      const payments = Array.from({ length: rnd(8) }, () => ({ day: addDays('2026-01-10', rnd(240)), amountCents: rnd(2) ? Math.max(1, parts[rnd(parts.length)] + rnd(3) - 1) : 1 + rnd(15000) })).sort((a, b) => a.day.localeCompare(b.day));
      // A payment is for orders placed up to three days after it. So up to some payment the orders placed by then are the limit, and every
      // payment after that one is used in full: the smallest such sum is the most that can be paid.
      const placedBy = (day: string) => sum(orders.filter((o) => addDays(o.day!, -3) <= day).map((o) => o.amountCents));
      const most = Math.min(...[-1, ...payments.keys()].map((k) => (k < 0 ? 0 : placedBy(payments[k].day)) + sum(payments.slice(k + 1).map((p) => p.amountCents))));
      const { remaining, balanceCents } = deriveRemaining(orders, payments);
      expect({ run, balanceCents }).toEqual({ run, balanceCents: sum(orders.map((o) => o.amountCents)) - most });
      expect(orders.every((o) => remaining.get(o.id)! >= 0 && remaining.get(o.id)! <= o.amountCents)).toBe(true);
    }
  });

  test('a payment of exactly an instalment paid that one, the nearest due day first', () => {
    expect(left([later('2026-10-01', 10000, 1), later('2026-10-20', 4000, 2)], paid(4000, '2026-11-18'))).toEqual({ 1: 10000, 2: 0 });
    expect(left([later('2026-10-01', 4000, 1), later('2026-10-20', 4000, 2)], paid(4000, '2026-11-18'))).toEqual({ 1: 4000, 2: 0 });
    expect(left([later('2026-10-01', 4000, 1), later('2026-10-20', 4000, 2)], paid(4000, '2026-10-31'))).toEqual({ 1: 0, 2: 4000 });
    expect(left([later('2026-10-01', 10000, 1), later('2026-10-20', 4000, 2)], paid(5000, '2026-11-18'))).toEqual({ 1: 5000, 2: 4000 });
  });

  const refunded = (o: Partial<RefundedOrder> = {}): RefundedOrder => ({ day: '2026-10-01', refundedAt: '2026-11-10', totalCents: 9000, table: tableAsOrdered(9000, '{"plan":"pay_in_3","instalments":[]}', '2026-10-01'), ...o });
  test('what was paid on a refunded order pays no other: a part of it, all of it at once, and only up to its refund', () => {
    const open = [later('2026-10-05', 5000, 1)];
    expect(left(open, paid(3000, '2026-10-31'), [refunded()])).toEqual({ 1: 5000 });
    expect(left(open, paid(9000, '2026-10-20'), [refunded()])).toEqual({ 1: 5000 });
    expect(left(open, paid(3000, '2026-11-13'), [refunded()])).toEqual({ 1: 5000 });
    expect(left(open, paid(3000, '2026-11-14'), [refunded()])).toEqual({ 1: 2000 });
    expect(left(open, [...paid(3000, '2026-10-01'), ...paid(3000, '2026-10-31'), ...paid(3000, '2026-11-02'), ...paid(3000, '2026-11-03')], [refunded()])).toEqual({ 1: 2000 });
  });

  test('beside a refunded order of the same amount: after its refund, and on the same due day, the order that is still owed goes first', () => {
    const gone = refunded({ totalCents: 4000, table: [{ due: '2026-10-31', amountCents: 4000 }] });
    expect(left([later('2026-11-05', 4000, 1)], paid(4000, '2026-11-11'), [gone])).toEqual({ 1: 0 });
    expect(left([{ ...later('2026-10-05', 4000, 1), table: gone.table }], paid(4000, '2026-10-31'), [gone])).toEqual({ 1: 0 });
    // Up to its refund the nearest due day decides, as before.
    expect(left([later('2026-11-05', 4000, 1)], paid(4000, '2026-11-09'), [gone])).toEqual({ 1: 4000 });
  });

  test('an order lowered by a part refund: what was paid above its price now pays no other', () => {
    const lowered = { ...inThree('2026-09-20', 10000, 1), amountCents: 5000, orderedCents: 10000 };
    expect(left([lowered, later('2026-10-20', 5000, 2)], [...paid(3334, '2026-09-20'), ...paid(3333, '2026-10-20')])).toEqual({ 1: 0, 2: 5000 });
  });

  test('a payment of the price an order had before its refund is for another order that still owes that', () => {
    const lowered = (id: number) => ({ ...later('2026-11-01', 10000, id), amountCents: 5000, orderedCents: 10000, loweredOn: '2026-11-05' });
    for (const [a, b] of [[1, 2], [2, 1]]) for (const amounts of [[10000, 5000], [5000, 10000]]) {
      expect({ a, amounts, left: left([lowered(a), later('2026-11-01', 10000, b)], amounts.flatMap((x) => paid(x, '2026-12-01'))) }).toEqual({ a, amounts, left: { 1: 0, 2: 0 } });
    }
    // No other order of that price: it is this one's, as before.
    expect(left([lowered(1), later('2026-10-20', 7000, 2)], paid(10000, '2026-12-01'))).toEqual({ 1: 0, 2: 7000 });
  });
  test('an instalment that a lowered order still owes is its own', () => {
    const lowered = { ...inThree('2026-10-01', 9000, 1), amountCents: 6000, orderedCents: 9000, loweredOn: '2026-10-10' };
    const other = inThree('2026-11-01', 9000, 2);
    const own = [...paid(3000, '2026-10-01'), ...paid(3000, '2026-10-31')];
    expect(left([lowered, other], own)).toEqual({ 1: 0, 2: 9000 });
    expect(left([lowered, other], [...own, ...paid(3000, '2026-11-30')])).toEqual({ 1: 0, 2: 6000 });
  });

  test('a payment pays no order placed after it, but for three days', () => {
    expect(left([later('2026-11-01', 10000, 1)], paid(6000, '2026-10-28'))).toEqual({ 1: 10000 });
    expect(left([later('2026-11-01', 10000, 1)], paid(6000, '2026-10-29'))).toEqual({ 1: 4000 });
  });

  test('all of it explained by refunded orders, or not', () => {
    expect(allRefunded(paid(3000, '2026-10-31'), [refunded()])).toBe(true);
    expect(allRefunded(paid(3100, '2026-10-31'), [refunded()])).toBe(false);
    expect(allRefunded([], [refunded()])).toBe(false);
  });
});

// Clarity C8: a shared order. € 309 in three parts of 103, 5 October, 4 November and 4 December.
describe('your part of each instalment', () => {
  const table = [{ due: '2026-10-05', amountCents: 10300 }, { due: '2026-11-04', amountCents: 10300 }, { due: '2026-12-04', amountCents: 10300 }];
  const change = (day: string, amountCents: number, othersCents: number) => ({ day, amountCents, othersCents });
  const half = change('2026-10-05', 30900, 15450);
  const of = (parts: typeof table, ...changes: ReturnType<typeof change>[]) => yourParts(parts, changes).map((p) => [p.due, p.amountCents, p.bankCents]);
  const mine = (...a: Parameters<typeof of>) => of(...a).map((p) => p[1]);

  test('each part less the others\' part of it, to the cent, and what the bank takes beside it', () => {
    expect(of(table, half)).toEqual([['2026-10-05', 5150, 10300], ['2026-11-04', 5150, 10300], ['2026-12-04', 5150, 10300]]);
    expect(mine(table, change('2026-10-05', 30900, 10000))).toEqual([6966, 6967, 6967]); // 33,34 + 33,33 + 33,33
    expect(mine([{ due: '2026-10-05', amountCents: 3434 }, { due: '2026-11-04', amountCents: 3433 }, { due: '2026-12-04', amountCents: 3433 }], change('2026-10-05', 10300, 5150))).toEqual([1717, 1716, 1717]);
    expect(mine(table, change('2026-10-05', 30900, 0))).toEqual([10300, 10300, 10300]);
  });

  test('divided otherwise: the parts that fell due stay as they were counted, the others hold the rest', () => {
    expect(mine(table, half, change('2026-10-28', 0, -6180))).toEqual([5150, 8240, 8240]);
    expect(mine(table, half, change('2026-11-04', 0, 6180))).toEqual([5150, 2060, 2060]); // a part of that very day is still to come
    expect(mine(table, half, change('2026-10-28', 0, -6180), change('2026-11-28', 0, 6180))).toEqual([5150, 8240, 2060]);
  });

  test('what the parts to come cannot hold is an entry on the day of the change, which the bank knows nothing of', () => {
    expect(of(table, half, change('2026-10-28', 0, -15450))).toEqual([['2026-10-05', 5150, 10300], ['2026-11-04', 10300, 10300], ['2026-12-04', 10300, 10300], ['2026-10-28', 5150, 0]]);
    expect(of(table, half, change('2026-12-20', 0, -6180)).at(-1)).toEqual(['2026-12-20', 6180, 0]); // all of it was due
    expect(mine(table, half, change('2026-10-28', 0, -15450), change('2026-10-28', 0, 15450))).toEqual([5150, 2575, 2575, 5150]); // shared again that day: their part of the first one came back to you, so it is in the two to come
  });

  test('money back leaves the division as it is; the table has the lower price', () => {
    const lowered = [{ due: '2026-10-05', amountCents: 10300 }, { due: '2026-11-04', amountCents: 10300 }, { due: '2026-12-04', amountCents: 300 }];
    expect(mine(lowered, half, change('2026-10-20', -10000, -5000))).toEqual([5150, 5150, 150]);
    expect(mine(table, half, change('2026-10-20', -30900, -15450), change('2026-10-22', 30900, 15450))).toEqual([5150, 5150, 5150]); // cancelled, and it went on after all
  });

  test('whatever happens, the parts add up to the order less what the others owe of it now', () => {
    let seed = 7;
    const int = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    for (let run = 0; run < 300; run++) {
      const price = 100 + int(50000), third = Math.floor(price / 3);
      const parts = [{ due: '2026-10-05', amountCents: price - 2 * third }, { due: '2026-11-04', amountCents: third }, { due: '2026-12-04', amountCents: third }];
      let others = int(price + 1);
      const changes = [change('2026-10-05', price, others)];
      for (const day of ['2026-10-05', '2026-10-28', '2026-11-20', '2026-12-10'].slice(0, int(5))) { const to = int(price + 1); changes.push(change(day, 0, to - others)); others = to; }
      const got = yourParts(parts, changes);
      expect(got.reduce((a, p) => a + p.amountCents, 0)).toBe(price - others);
      expect(got.reduce((a, p) => a + p.bankCents, 0)).toBe(price);
      expect(got.slice(0, 3).every((p) => p.amountCents >= 0 && p.amountCents <= p.bankCents)).toBe(true);
    }
  });
});
