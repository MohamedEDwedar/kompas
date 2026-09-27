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
