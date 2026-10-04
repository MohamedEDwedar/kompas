import type { Offer } from '@/engine/priceTypes';
import { offerParts } from '../offerText';

const o = (text: string, coupon?: Offer['coupon']): Offer => ({ kind: 'percent', percent: 20, validFrom: null, validUntil: null, text, ...(coupon ? { coupon } : {}) });

test('the store text stays as written; a coupon adds our words in the language', () => {
  expect(offerParts(o('2 VOOR 3.49'), 'en')).toEqual(['2 VOOR 3.49']);
  expect(offerParts(o('20% KORTING', { source: 'lidl-plus', activated: true }), 'en')).toEqual(['20% KORTING', 'Lidl Plus coupon']);
  expect(offerParts(o('20% KORTING', { source: 'lidl-plus', activated: false }), 'en')).toEqual(['20% KORTING', 'Lidl Plus coupon', 'Activate it in the Lidl Plus app']);
  expect(offerParts(o('20% KORTING', { source: 'lidl-plus', activated: false }), 'nl')).toEqual(['20% KORTING', 'Lidl Plus-coupon', 'Activeer hem in de Lidl Plus-app']);
  expect(offerParts(o('20% KORTING', { source: 'lidl-plus', activated: false }), 'ar')[2]).toBe('فعّلها في تطبيق Lidl Plus');
});

test('an offer with no text of its own says "Store deal"', () => {
  expect(offerParts(o(''), 'en')).toEqual(['Store deal']);
  expect(offerParts(o(' '), 'nl')).toEqual(['Winkelaanbieding']);
});

test('a coupon of a source with no wording in config adds none of our words', () => {
  expect(offerParts(o('20% KORTING', { source: 'someone-else', activated: false }), 'en')).toEqual(['20% KORTING']);
});
