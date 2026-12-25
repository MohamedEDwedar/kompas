import { parseSharedText } from '../share';

// Phase 6b Task 3 (§15.1): text shared from a shop or browser → a prefilled "Kan ik dit betalen?".
test('euro amounts, a label and a link in shared text', () => {
  expect(parseSharedText('Nike Air Max 90 € 129,95 https://www.zalando.nl/x')).toEqual({ amountCents: 12995, label: 'Nike Air Max 90', url: 'https://www.zalando.nl/x' });
  expect(parseSharedText('€79')).toEqual({ amountCents: 7900, label: null, url: null });
  expect(parseSharedText('https://bol.com/p/1')).toEqual({ amountCents: null, label: null, url: 'https://bol.com/p/1' });
  expect(parseSharedText('Koptelefoon EUR 249.00')).toEqual({ amountCents: 24900, label: 'Koptelefoon', url: null });
  expect(parseSharedText('Fiets € 1.299,00')).toEqual({ amountCents: 129900, label: 'Fiets', url: null });
  expect(parseSharedText('Lamp 49,99 €')).toEqual({ amountCents: 4999, label: 'Lamp', url: null });
});

test('a very long title is cut to 60 characters', () => {
  expect(parseSharedText(`${'x'.repeat(80)} € 10`).label).toHaveLength(60);
});

// A shop page writes a price the English or the Dutch way; reading "€1,299.00" as € 1,29 made the thing a thousand
// times cheaper.
const cents = (text: string) => parseSharedText(text).amountCents;

test.each([
  ['1,299.00', 129900], ['1.299,00', 129900], ['1299', 129900], ['1,299', 129900], ['1.299', 129900],
  ['12,99', 1299], ['12.99', 1299], ['1 299,00', 129900], ['1.234.567,89', 123456789], ['1,234,567.89', 123456789],
] as const)('"%s" with the currency before or after it', (price, expected) => {
  for (const text of [`€${price}`, `€ ${price}`, `€\u00a0${price}`, `EUR ${price}`, `EUR${price}`, `${price}€`, `${price} €`, `${price} EUR`, `${price}EUR`]) {
    expect([text, cents(text)]).toEqual([text, expected]);
  }
});

test.each([
  ['from €12.99', 1299],
  ['€ 129,-', 12900],
  ['€1.299,-', 129900],
  ['€ 1\u00a0299', 129900],
  ['1\u202f299 €', 129900],
  ['١٬٢٩٩٫٠٠ يورو', 129900],
  ['€ ١٢٫٩٩', 1299],
  ['١٬٢٩٩ €', 129900],
  ['-25% € 79', 7900],
  ['€ 79 (25% korting)', 7900],
  ['Sony WH-1000XM5 € 299,00', 29900],
  ['Galaxy S24 899 €', 89900],
  ['Air Max 90 € 129', 12900],
  ['Jas, 2 stuks voor € 15', 1500],
  ['€ 12,99 3 stuks', 1299],
  ['€ 1.299,00 nu online, €1299', 129900],
  ['Fiets: 1 299,00 €', 129900],
] as const)('one price in "%s"', (text, expected) => {
  expect(cents(text)).toBe(expected);
});

// In doubt the field stays empty: the owner types the price, which is better than a wrong answer.
test.each([
  'Jas € 80 € 60', // old and new price
  'van €1,299.00 voor € 999,00', // two notations, two prices
  '99 € 79 €',
  '€99.95 79.95', // the second without a currency
  '€ 10-20',
  '€ 10 - € 20',
  '2x € 4,99', // the price of one, the total is not written
  '€ 1,29,9', // not a number
  '€ 0.999 per liter', // three decimals
  'Xbox Series 2 499,00 €', // a model number before the price, or thousands
  'Air Max 90 129,95 €',
  '1299 € 2 jaar garantie', // the number before or after the sign
  '€ 0',
])('no amount from "%s"', (text) => {
  expect(cents(text)).toBeNull();
});

test('no price: no currency, or only a percentage', () => {
  expect(cents('Nike Air Max 90')).toBeNull();
  expect(cents('1299')).toBeNull();
  expect(cents('Nu 20% korting')).toBeNull();
});

test('the label loses the price it took, and keeps the text when none was taken', () => {
  expect(parseSharedText('Laptop €1,299.00 https://shop.example/p/1').label).toBe('Laptop');
  expect(parseSharedText('Lamp 129,- EUR').label).toBe('Lamp');
  expect(parseSharedText('Jas € 80 € 60').label).toBe('Jas € 80 € 60');
});
