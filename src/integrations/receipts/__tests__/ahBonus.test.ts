import { getPosReceipt } from '../providers/ah/client';
import { normaliseAh } from '../providers/ah/normalise';

// Shops repair: bonus discounts, deposits, stamps and weights come from receipt-level / extra product fields.
const money = (a: number) => ({ amount: a });
const prod = (name: string, amount: number, extra: Record<string, unknown> = {}) => ({ id: 1, quantity: 1, name, price: money(amount), amount: money(amount), ...extra });
const sum = (r: ReturnType<typeof normaliseAh>) => r.items.reduce((a, i) => a + i.line_total_cents - i.discount_cents, 0);
const sm = { externalId: 'x', purchasedAt: '2026-09-10', totalCents: null };
const det = (d: Record<string, unknown>) => ({ id: 'x', products: [], ...d }) as never;

test('a receipt-level BONUS discount lowers the product it names', () => {
  const r = normaliseAh(det({ products: [prod('CAKE DECOR', 2.69), prod('DRUIVEN WIT', 2.59), prod('SM TORTILLA', 2.99)], discounts: [{ name: 'BONUS DRUIVEN WIT', amount: money(-2.2) }], total: money(6.07) }), sm);
  expect(r.items.find((i) => i.name === 'DRUIVEN WIT')!.discount_cents).toBe(220);
  expect(sum(r)).toBe(607);
  expect(r.total_cents).toBe(607);
});

test('a product deposit is its own Statiegeld item right after the product', () => {
  const r = normaliseAh(det({ products: [prod('TYRELL CHIPS', 1.5), prod('GEKOELD SAP', 2.4, { deposit: money(0.15) })], total: money(4.05) }), sm);
  expect(r.items.map((i) => [i.name, i.line_total_cents])).toEqual([['TYRELL CHIPS', 150], ['GEKOELD SAP', 240], ['Statiegeld', 15]]);
  expect(sum(r)).toBe(405);
});

test('an unmatched negative line after a product with a deposit lands on the product, never on Statiegeld', () => {
  const r = normaliseAh(det({ products: [prod('GEKOELD SAP', 2.4, { deposit: money(0.15) }), prod('BONUS ONBEKEND', -0.4)] }), sm);
  expect(r.items.map((i) => [i.name, i.line_total_cents, i.discount_cents])).toEqual([['GEKOELD SAP', 240, 40], ['Statiegeld', 15, 0]]);
});

test('stamps given as a list are summed into one Koopzegels item', () => {
  const r = normaliseAh(det({ products: [prod('A', 1)], stamps: [{ quantity: 1, amount: money(0.5) }, { quantity: 2, amount: money(1) }] }), sm);
  expect(r.items.filter((i) => i.name === 'Koopzegels')).toEqual([expect.objectContaining({ line_total_cents: 150 })]);
});

test('a weighed product, personal discount, stamps, an unmatched discount', () => {
  const r = normaliseAh(det({
    products: [prod('AH KIPFILET', 5, { price: money(10), weight: { amount: 0.5, unit: 'KG' } }), prod('AH GRAMS', 1, { price: money(2), weight: { amount: 500, unit: 'G' } }), prod('AH MELK ONGEBR', 1.2), prod('KAAS', 3)],
    discountPersonal: [{ description: 'BONUS AH MELK', amount: money(0.3) }],
    discounts: [{ name: 'NIETS', amount: money(0.5) }],
    stamps: { quantity: 2, amount: money(1) },
  }), sm);
  expect(r.items[0]).toMatchObject({ qty: 0.5, unit: 'kg', unit_price_cents: 1000, line_total_cents: 500 });
  expect(r.items[1]).toMatchObject({ qty: 0.5, unit: 'kg', unit_price_cents: 200 });
  expect(r.items.find((i) => i.name === 'AH MELK ONGEBR')!.discount_cents).toBe(30);
  expect(r.items.find((i) => i.name === 'KAAS')!.discount_cents).toBe(0);
  expect(r.items.find((i) => i.name === 'Bonus NIETS')).toMatchObject({ line_total_cents: -50, discount_cents: 0 });
  expect(r.items[r.items.length - 1]).toMatchObject({ name: 'Koopzegels', line_total_cents: 100, qty: 1 });
});

test('a detail with only products still normalises; the city is the store', () => {
  const r = normaliseAh(det({ products: [prod('A', 1)] }), sm);
  expect(r.total_cents).toBe(100);
  expect(r.store).toBeNull();
  expect(normaliseAh(det({ products: [prod('A', 1)], address: { city: 'UTRECHT' } }), sm).store).toBe('UTRECHT');
});

test('the DETAIL query asks for the discount, deposit, weight, stamp, total and address fields', async () => {
  let q = '';
  const f = (async (_u: string, init: RequestInit) => { q = String(JSON.parse(String(init.body)).query); return { ok: true, status: 200, json: async () => ({ data: { posReceiptDetails: { id: 'x', products: [] } } }), text: async () => '' }; }) as unknown as typeof fetch;
  await getPosReceipt('tok', 'x', f);
  for (const s of ['discounts', 'discountPersonal', 'stamps', 'deposit', 'weight', 'total', 'address']) expect(q).toContain(s);
});

test('discountPersonal and discounts may each come back as one object instead of a list', () => {
  const p = [prod('KAAS', 3), prod('AH MELK ONGEBR', 1.2)];
  const a = normaliseAh(det({ products: p, discountPersonal: { description: 'BONUS AH MELK', amount: money(0.3) } }), sm);
  expect(a.items.find((i) => i.name === 'AH MELK ONGEBR')!.discount_cents).toBe(30);
  const b = normaliseAh(det({ products: p, discounts: { name: 'BONUS KAAS', amount: money(-0.5) } }), sm);
  expect(b.items.find((i) => i.name === 'KAAS')!.discount_cents).toBe(50);
});

// The owner's real receipts: AH's discount names are 12-character till codes, not product names.
const fx = (n: number) => require(`../../../../tests/fixtures/ah/ah-${n}.json`);
const named = (r: ReturnType<typeof normaliseAh>, n: string) => r.items.find((i) => i.name === n)!;

test('real receipt A: AHWITTEDRUIV finds DRUIVEN WIT; IB:SANTAMARI stays a bonus line', () => {
  const r = normaliseAh(fx(25), { ...sm, totalCents: 607 });
  expect(named(r, 'DRUIVEN WIT').discount_cents).toBe(70);
  expect(named(r, 'SM TORTILLA').discount_cents).toBe(0);
  expect(named(r, 'Bonus IB:SANTAMARI')).toMatchObject({ qty: 1, line_total_cents: -150, discount_cents: 0 });
  expect(sum(r)).toBe(607);
});

test('real receipt B: ALLEB&JENMAG stays a bonus line, BONUS BOX 0 is skipped, the weighed tomato is kg', () => {
  const r = normaliseAh(fx(45), { ...sm, totalCents: 1727 });
  expect(r.items.filter((i) => i.discount_cents)).toEqual([]);
  expect(named(r, 'Bonus ALLEB&JENMAG')).toMatchObject({ qty: 1, line_total_cents: -769, discount_cents: 0 });
  expect(named(r, 'TROSTOMAAT')).toMatchObject({ qty: 0.533, unit: 'kg' });
  expect(r.items.some((i) => /BOX/.test(i.name))).toBe(false);
  expect(sum(r)).toBe(1727);
});

test('a discount code sharing >= 4 letters equally with two products is a Bonus line, not a guess', () => {
  const products = [prod('AH WITTE DRUIVEN', 2), prod('AH WITTE BONEN', 1)];
  const tie = normaliseAh(det({ products, discounts: [{ name: 'AHWITTE', amount: money(-0.5) }] }), sm);
  expect(tie.items.map((i) => [i.name, i.discount_cents])).toEqual([['AH WITTE DRUIVEN', 0], ['AH WITTE BONEN', 0], ['Bonus AHWITTE', 0]]);
  const unique = normaliseAh(det({ products, discounts: [{ name: 'AHWITTEDRUIV', amount: money(-0.5) }] }), sm);
  expect(unique.items[0].discount_cents).toBe(50);
});

test('a discount code with only 3 shared letters is a Bonus line', () => {
  const r = normaliseAh(det({ products: [prod('KAAS', 2)], discounts: [{ name: 'KAA', amount: money(-0.5) }] }), sm);
  expect(r.items.find((i) => i.name === 'Bonus KAA')).toBeTruthy();
});
