import { buyingDay, parseOffer, priceFor } from '../offers';
import type { Offer, Quote } from '../priceTypes';

const q = (priceCents: number, offer?: Offer, unit: Quote['unit'] = 'pc'): Quote => ({ store: 'x', title: 't', sizeNorm: 1, unit, priceCents, unitPriceCents: priceCents, kind: 'app', sourceId: 'x', fetchedAt: '2026-10-01T00:00:00Z', offer });
test('Review Focus 3: 1+1 free at qty 1 gives no saving; at qty 2 it halves the pair', () => {
  const o = parseOffer('1+1 gratis', '2026-09-28', '2026-10-04');
  expect(priceFor(q(200, o), 1, '2026-10-03')).toEqual({ cents: 200, offerApplied: false, offerIgnored: 'qty' });
  expect(priceFor(q(200, o), 2, '2026-10-03')).toEqual({ cents: 200, offerApplied: true });
  expect(priceFor(q(200, o), 3, '2026-10-03')).toEqual({ cents: 400, offerApplied: true }); // one pair free, one full price
});
test('an offer that ended the day before the shopping day is ignored', () => {
  const o = parseOffer('25% korting', '2026-09-28', '2026-10-02'); // Friday
  expect(priceFor(q(200, o), 1, '2026-10-03')).toEqual({ cents: 200, offerApplied: false, offerIgnored: 'expired' }); // Saturday
  expect(priceFor(q(200, parseOffer('25% korting', '2026-10-05', null)), 1, '2026-10-03').offerIgnored).toBe('expired');
});
test('percent offers round to whole cents; groups; second half', () => {
  expect(priceFor(q(199, parseOffer('25% korting', null, null)), 1, '2026-10-03').cents).toBe(149); // 149.25 -> 149
  expect(priceFor(q(333, parseOffer('25% korting', null, null)), 3, '2026-10-03').cents).toBe(749); // 999 * .75 = 749.25
  expect(priceFor(q(200, parseOffer('2 voor € 3', null, null)), 2, '2026-10-03').cents).toBe(300);
  expect(priceFor(q(200, parseOffer('2 voor € 3', null, null)), 1, '2026-10-03').cents).toBe(200);
  expect(priceFor(q(200, parseOffer('2 voor € 3', null, null)), 5, '2026-10-03').cents).toBe(800);
  expect(priceFor(q(200, parseOffer('2e halve prijs', null, null)), 2, '2026-10-03').cents).toBe(300);
  expect(priceFor(q(200, parseOffer('2e halve prijs', null, null)), 1, '2026-10-03').offerIgnored).toBe('qty');
});
test('fixed price and parsing of Dutch store text', () => {
  expect(priceFor(q(299, parseOffer('nu € 1,99', null, null)), 3, '2026-10-03')).toEqual({ cents: 597, offerApplied: true });
  expect(parseOffer('2 voor € 3,50', null, null)).toMatchObject({ kind: 'x_for_y', x: 2, yCents: 350 });
  expect(parseOffer('2+1 gratis', null, null)).toMatchObject({ kind: 'n_plus_m', n: 2, m: 1 });
});
test('a weighted item is priced by weight, and an unparsable offer is shown but not counted', () => {
  expect(priceFor(q(1000, undefined, 'kg'), 0.5, '2026-10-03').cents).toBe(500);
  const u = parseOffer('Extra voordelig!', null, null);
  expect(u.kind).toBe('unknown');
  expect(u.text).toBe('Extra voordelig!');
  expect(priceFor(q(200, u), 1, '2026-10-03')).toEqual({ cents: 200, offerApplied: false, offerIgnored: 'unknown' });
});
test('C3: a kg/l item against a pack of the same unit is priced per kg/l, offers on that base; other units stay per pack', () => {
  const pack = (priceCents: number, sizeNorm: number, unit: Quote['unit'], offer?: Offer): Quote => ({ ...q(priceCents, offer, unit), sizeNorm });
  expect(priceFor(pack(400, 0.4, 'kg'), 1.5, '2026-10-03', 'kg').cents).toBe(1500); // 3.75 packs of 400 g
  expect(priceFor(pack(799, 0.8, 'kg'), 0.5, '2026-10-03', 'kg').cents).toBe(499);
  expect(priceFor(pack(400, 0.4, 'kg', parseOffer('25% korting', null, null)), 1.5, '2026-10-03', 'kg')).toEqual({ cents: 1125, offerApplied: true });
  expect(priceFor(pack(400, 0.4, 'kg', parseOffer('nu € 3,00', null, null)), 1.5, '2026-10-03', 'kg').cents).toBe(1125);
  expect(priceFor(pack(200, 12, 'pc'), 2, '2026-10-03', 'pc').cents).toBe(400); // pieces: per pack
  expect(priceFor(pack(400, 0.4, 'kg'), 2, '2026-10-03', 'l').cents).toBe(800); // units differ: per pack
  expect(priceFor(pack(400, 0.4, 'kg'), 2, '2026-10-03').cents).toBe(800); // no unit: per pack
});
test('an offer never makes the item dearer; nth_half on an odd price charges the extra cent', () => {
  expect(priceFor(q(200, parseOffer('2 voor € 5,00', null, null)), 2, '2026-10-03')).toEqual({ cents: 400, offerApplied: false });
  expect(priceFor(q(250, parseOffer('nu € 3,00', null, null)), 1, '2026-10-03')).toEqual({ cents: 250, offerApplied: false });
  expect(priceFor(q(199, parseOffer('2e halve prijs', null, null)), 2, '2026-10-03').cents).toBe(299); // 199 + (199 - floor(199 / 2))
});
// Clarity C11: "voor €1.299,00" was read as € 1,30, and that is a price which makes a shop the cheapest.
test.each([
  ['nu € 1.299,00', { kind: 'fixed_price', priceCents: 129900 }],
  ['voor €1,299.00', { kind: 'fixed_price', priceCents: 129900 }],
  ['nu 1.299', { kind: 'fixed_price', priceCents: 129900 }],
  ['voor € 1,299', { kind: 'fixed_price', priceCents: 129900 }],
  ['nu € 1.299,-', { kind: 'fixed_price', priceCents: 129900 }],
  ['2 voor € 2.499,-', { kind: 'x_for_y', x: 2, yCents: 249900 }],
  ['nu 12,50', { kind: 'fixed_price', priceCents: 1250 }],
  ['voor 3', { kind: 'fixed_price', priceCents: 300 }],
])('%s: an amount of a thousand or more is read whole, in the Dutch and the English notation', (text, want) => {
  expect(parseOffer(text, null, null)).toMatchObject(want);
});
test('an amount that cannot be read with certainty makes an offer that is shown and not counted', () => {
  for (const text of ['nu € 0.999', 'voor 1.29.99', '2 voor € 1,2345']) expect(parseOffer(text, null, null)).toMatchObject({ kind: 'unknown', text });
  expect(priceFor(q(149900, parseOffer('nu € 1.299,00', null, null)), 1, '2026-10-03')).toEqual({ cents: 129900, offerApplied: true });
  expect(priceFor(q(149900, parseOffer('nu € 0.999', null, null)), 1, '2026-10-03')).toEqual({ cents: 149900, offerApplied: false, offerIgnored: 'unknown' });
});
// The review of C11 steps 4 and 5: texts that gave a wrong amount, or an amount for something else.
test.each([
  'nu € 1 299,00', 'nu € 1\u00a0299,00', '2 voor € 1 299,00', 'voor 4,49 350 gram', // a space inside the amount, or after it a number of something else
  'voor 1,29 per 100 gram', '2 voor 3,00 per kilo', 'nu 0,99 per 100g', 'voor 1,10 per liter', // not the price of a pack
  'Van €12 voor €9', 'van 12 voor 9', '€12 voor €9', // the price it was, not a number of packs
])('unknown, so shown and not counted: %s', (text) => expect(parseOffer(text, null, null)).toMatchObject({ kind: 'unknown', text }));
test('what stays: a price per piece, and a number of packs in the middle of a text', () => {
  expect(parseOffer('voor 1,29 per stuk', null, null)).toMatchObject({ kind: 'fixed_price', priceCents: 129 });
  expect(parseOffer('Bonus 3 voor 5,00', null, null)).toMatchObject({ kind: 'x_for_y', x: 3, yCents: 500 });
  expect(parseOffer('nu 2,69 van 3,49', null, null)).toMatchObject({ kind: 'fixed_price', priceCents: 269 });
});
test('offers are judged on the shopping day, or on today once that day is past (S-23)', () => {
  expect([buyingDay('2026-10-07', '2026-10-05'), buyingDay('2026-10-07', '2026-10-07'), buyingDay('2026-10-07', '2026-10-10'), buyingDay(null, '2026-10-10')])
    .toEqual(['2026-10-07', '2026-10-07', '2026-10-10', '2026-10-10']);
});
