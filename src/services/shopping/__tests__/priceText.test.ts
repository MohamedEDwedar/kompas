import { couponHint, offerChip, sourceIcons, whenLabel } from '../priceText';
import type { StoreLine } from '@/services/shopping/prices';
import type { Offer } from '@/engine/priceTypes';

const line = (offer: Offer): StoreLine => {
  const chosen = { store: 'lidl', title: 'Zoete trostomaten', sizeNorm: null, unit: null, priceCents: 200, unitPriceCents: null, kind: 'app' as const, sourceId: 'lidl', fetchedAt: '2026-10-04T08:00:00.000Z', offer };
  return { store: 'lidl', cents: 160, chosen, state: 'single' as StoreLine['state'], offerApplied: true, quotes: [chosen] };
};
const week = { validFrom: '2026-09-28', validUntil: '2026-10-10' };

test('a Lidl Plus coupon names itself on the chip and, until activated, the sheet says to activate it', () => {
  const l = line({ kind: 'percent', percent: 20, text: '20% KORTING', coupon: { source: 'lidl-plus', activated: false }, ...week });
  expect(offerChip(l, 1, '2026-10-05', 'en')?.chip).toBe('20 % off · Lidl Plus coupon');
  expect(couponHint(l, 'en')?.chip).toBe('Activate it in the Lidl Plus app');
  expect(couponHint(line({ kind: 'percent', percent: 20, text: '20% KORTING', coupon: { source: 'lidl-plus', activated: true }, ...week }), 'en')).toBeNull();
});

test('a store deal without its own text reads "Shop deal", never an empty chip', () => {
  const l = line({ kind: 'fixed_price', priceCents: 150, text: '', ...week } as Offer);
  expect(offerChip(l, 1, '2026-10-05', 'en')?.chip).toBe('Shop deal');
});

test('a price from the receipts names them; a day without a time shows no time', () => {
  const l = line({ kind: 'percent', percent: 20, text: '20% KORTING', ...week });
  l.quotes = [{ ...l.chosen, kind: 'receipt', sourceId: 'receipts', fetchedAt: '2026-09-03' }];
  expect(sourceIcons(l, 'en')).toEqual({ sources: [{ kind: 'receipt', label: 'Your receipts' }] });
  const now = new Date('2026-09-23T10:00:00Z');
  expect(whenLabel('2026-09-03', now, 'en')).toBe('3 Sep');
  expect(whenLabel('2026-09-22', now, 'en')).toBe('yesterday');
  expect(whenLabel('2026-09-22T16:20:00.000Z', now, 'en')).toBe('yesterday 18:20');
});

test('a coupon of an unknown source is just an offer: no coupon words, no activate hint', () => {
  const l = line({ kind: 'percent', percent: 20, text: '20% KORTING', coupon: { source: 'someone-else', activated: false }, ...week });
  expect(offerChip(l, 1, '2026-10-05', 'en')?.chip).toBe('20 % off');
  expect(couponHint(l, 'en')).toBeNull();
});

test('K7: the chip prices a kg item by weight like the line does (3 kg against a 2 kg "2nd half price" pack is 1.5 packs)', () => {
  const l = line({ kind: 'nth_half', text: '2e halve prijs', ...week } as Offer);
  l.chosen = { ...l.chosen, unit: 'kg', sizeNorm: 2 };
  expect(offerChip(l, 3, '2026-10-05', 'en', 'kg')?.chip).toBe('2nd half price: buy 2');
});
