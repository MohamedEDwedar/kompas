import { parseOffer } from '../offers';

// Every offer text found in the live recordings of 4 Oct 2026 (AH, Lidl, Jumbo).
const none = { validFrom: null, validUntil: null };
test.each([
  ['2 VOOR 3.49', { kind: 'x_for_y', x: 2, yCents: 349 }],
  ['4 voor 7.99', { kind: 'x_for_y', x: 4, yCents: 799 }],
  ['3 voor 6,00', { kind: 'x_for_y', x: 3, yCents: 600 }],
  ['2 voor 2,99', { kind: 'x_for_y', x: 2, yCents: 299 }],
  ['1 + 1 GRATIS', { kind: 'n_plus_m', n: 1, m: 1 }],
  ['5+1 gratis', { kind: 'n_plus_m', n: 5, m: 1 }],
  ['10+2 gratis', { kind: 'n_plus_m', n: 10, m: 2 }],
  ['2e Halve Prijs', { kind: 'nth_half' }],
  ['VOOR 1.99', { kind: 'fixed_price', priceCents: 199 }],
  ['NU €1,69 Van €2,69', { kind: 'fixed_price', priceCents: 169 }],
  ['-25%', { kind: 'percent', percent: 25 }],
  ['20% KORTING', { kind: 'percent', percent: 20 }],
  ['10% korting', { kind: 'percent', percent: 10 }],
  ['25% KORTING Van €0,99-11,99 voor €0,74-8,99.', { kind: 'percent', percent: 25 }],
])('%s', (text, want) => {
  expect(parseOffer(text, null, null)).toEqual({ ...want, ...none, text });
});

// Never a wrong price: volume discounts (priced elsewhere), amounts off, conditions and delivery deals stay unknown.
test.each(['5% volume voordeel', '13.5% volume voordeel', '44% volumevoordeel', '€1 KORTING Van €5,99 voor €4,99', 'GRATIS', '€ 1,50 bezorgkorting', 'Gratis bezorging', 'Elders €2.79', '12-pack', 'Actie', '',
  'voor 4,49 per 350 gram' /* what a pack costs is not said: Jumbo's own promo price counts then */])(
  'unknown: %s', (text) => expect(parseOffer(text, null, null).kind).toBe('unknown'));
