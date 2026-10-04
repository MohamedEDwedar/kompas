import { normaliseAh } from '../providers/ah/normalise';

// Final review M5: the AH till-code matcher (longest shared run of letters >= 4, a tie is a Bonus line).
const money = (a: number) => ({ amount: a });
const prod = (name: string, amount: number) => ({ id: 1, quantity: 1, name, price: money(amount), amount: money(amount) });
const sm = { externalId: 'x', purchasedAt: '2026-09-10', totalCents: null };
const run = (products: string[], code: string) => normaliseAh({ id: 'x', products: products.map((n) => prod(n, 2)), discounts: [{ name: code, amount: money(-0.5) }] } as never, sm);

test('a tie between two products is a Bonus line, not a guess', () => {
  const r = run(['KAAS JONG', 'KAAS OUD'], 'AHKAASBONUS');
  expect(r.items.map((i) => [i.name, i.discount_cents])).toEqual([['KAAS JONG', 0], ['KAAS OUD', 0], ['Bonus AHKAASBONUS', 0]]);
});

test('4 shared letters hit; 3 do not and the discount becomes a Bonus line', () => {
  const hit = run(['MELK'], 'AHMELKXX');
  expect(hit.items.map((i) => [i.name, i.discount_cents])).toEqual([['MELK', 50]]);
  const miss = run(['MEL'], 'AHMELKXX');
  expect(miss.items.map((i) => [i.name, i.line_total_cents, i.discount_cents])).toEqual([['MEL', 200, 0], ['Bonus AHMELKXX', -50, 0]]);
});
