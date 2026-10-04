import { balances, owes, shareOf, validateSplit } from '../split';

const sum = (m: ReadonlyMap<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);

test('equal on an odd amount: the remainder goes to the payer', () => {
  const r = shareOf(1001, { mode: 'equal' }, ['a', 'b'], {}, 'b');
  expect([...r.shares]).toEqual(expect.arrayContaining([['a', 500], ['b', 501]]));
  expect(r.fellBack).toBe(false);
  expect(shareOf(100, { mode: 'equal' }, ['a', 'b', 'c'], {}, 'a').shares.get('a')).toBe(34);
});

test('3-way splits of odd amounts sum exactly and are deterministic', () => {
  for (const amount of [1, 2, 100, 101, 102, 999, 1001, 33333]) {
    const r = shareOf(amount, { mode: 'equal' }, ['a', 'b', 'c'], {}, 'b');
    expect(sum(r.shares)).toBe(amount);
    expect(shareOf(amount, { mode: 'equal' }, ['c', 'a', 'b'], {}, 'b').shares).toEqual(r.shares);
  }
  const r = shareOf(101, { mode: 'equal' }, ['a', 'b', 'c'], {}, 'c');
  expect([r.shares.get('a'), r.shares.get('b'), r.shares.get('c')]).toEqual([34, 33, 34]);
  const i = shareOf(100, { mode: 'income' }, ['a', 'b', 'c'], { a: 1, b: 1, c: 1 }, 'b');
  expect([i.shares.get('a'), i.shares.get('b'), i.shares.get('c')]).toEqual([33, 34, 33]);
});

test('by income 60/40', () => {
  const r = shareOf(1000, { mode: 'income' }, ['a', 'b'], { a: 3000, b: 2000 }, 'a');
  expect(r.shares.get('a')).toBe(600);
  expect(r.shares.get('b')).toBe(400);
});

test('Review Focus 2: a missing income falls back to equal and says so; custom must sum to 100', () => {
  const r = shareOf(1000, { mode: 'income' }, ['a', 'b'], { a: 3000, b: null }, 'a');
  expect(r.fellBack).toBe(true);
  expect(r.shares.get('a')).toBe(500);
  expect(shareOf(1000, { mode: 'income' }, ['a', 'b'], { a: 3000, b: 0 }, 'a').fellBack).toBe(true);
  expect(validateSplit({ mode: 'custom', percents: { a: 70, b: 20 } }, ['a', 'b'])).toBe('percents-not-100');
  expect(validateSplit({ mode: 'custom', percents: { a: 70, b: 30 } }, ['a', 'b'])).toBe('ok');
  expect(validateSplit({ mode: 'custom', percents: { a: 100, z: 0 } }, ['a', 'b'])).toBe('unknown-member');
  expect(validateSplit({ mode: 'equal' }, [])).toBe('no-members');
  expect(validateSplit({ mode: 'custom', percents: { a: 33.3, b: 33.3, c: 33.4 } }, ['a', 'b', 'c'])).toBe('ok');
});

test('custom 33.3 / 33.3 / 33.4 on 100 cents sums to 100; 70/30', () => {
  const r = shareOf(100, { mode: 'custom', percents: { a: 33.3, b: 33.3, c: 33.4 } }, ['a', 'b', 'c'], {}, 'a');
  expect(sum(r.shares)).toBe(100);
  expect([r.shares.get('a'), r.shares.get('b'), r.shares.get('c')]).toEqual([33, 33, 34]);
  const s = shareOf(1001, { mode: 'custom', percents: { a: 70, b: 30 } }, ['a', 'b'], {}, 'a');
  expect([s.shares.get('a'), s.shares.get('b')]).toEqual([701, 300]);
});

test('edge cases: unknown payer throws, zero amount, one member', () => {
  expect(() => shareOf(100, { mode: 'equal' }, ['a', 'b'], {}, 'z')).toThrow();
  expect([...shareOf(0, { mode: 'equal' }, ['a', 'b'], {}, 'a').shares.values()]).toEqual([0, 0]);
  expect(shareOf(777, { mode: 'income' }, ['a'], { a: 5 }, 'a').shares.get('a')).toBe(777);
});

test('balances: a pays 1200 rent 50/50, b settles 600 -> both zero; before settling a is owed 600', () => {
  const e = [{ payerId: 'a', amountCents: 1200, shares: new Map([['a', 600], ['b', 600]]) }];
  expect(balances(e, []).get('a')).toBe(600);
  expect(balances(e, []).get('b')).toBe(-600);
  const after = balances(e, [{ fromId: 'b', toId: 'a', amountCents: 600 }]);
  expect([...after.values()]).toEqual([0, 0]);
  expect(owes(balances(e, []), 'b')).toEqual([{ memberId: 'a', cents: -600 }]);
  expect(owes(balances(e, []), 'a')).toEqual([{ memberId: 'b', cents: 600 }]);
});

test('owes with three members nets to my side only', () => {
  const b = new Map([['a', 500], ['b', -200], ['c', -300]]);
  expect(owes(b, 'a')).toEqual([{ memberId: 'c', cents: 300 }, { memberId: 'b', cents: 200 }]);
  expect(owes(b, 'b')).toEqual([{ memberId: 'a', cents: -200 }]);
});

test('Review Focus 5: shares sum to the amount and balances net to zero over 5000 random cases', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32);
  for (let n = 0; n < 5000; n++) {
    const k = 2 + Math.floor(rnd() * 5);
    const ids = Array.from({ length: k }, (_, i) => `m${i}`);
    const amount = 1 + Math.floor(rnd() * 500_000);
    const payer = ids[Math.floor(rnd() * k)];
    const incomes = Object.fromEntries(ids.map((id) => [id, rnd() < 0.2 ? null : 1 + Math.floor(rnd() * 600_000)]));
    const mode = (['equal', 'income'] as const)[Math.floor(rnd() * 2)];
    const { shares } = shareOf(amount, { mode }, ids, incomes, payer);
    expect(sum(shares)).toBe(amount);
    expect(sum(balances([{ payerId: payer, amountCents: amount, shares }], []))).toBe(0);
  }
});

test('Review Focus 2: negative or non-finite percents are invalid even when they sum to 100', () => {
  expect(validateSplit({ mode: 'custom', percents: { a: 150, b: -50 } }, ['a', 'b'])).toBe('percents-invalid');
  expect(validateSplit({ mode: 'custom', percents: { a: Number.NaN, b: 100 } }, ['a', 'b'])).toBe('percents-invalid');
  expect(validateSplit({ mode: 'custom', percents: { a: Infinity, b: -Infinity } }, ['a', 'b'])).toBe('percents-invalid');
  expect(validateSplit({ mode: 'custom', percents: { a: 70, b: 30 } }, ['a', 'b'])).toBe('ok');
});
