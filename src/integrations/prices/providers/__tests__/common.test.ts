import { parseSize, productSize, resolveDays } from '../common';

// Every size text in the recordings of 4 Oct 2026.
test.each([
  ['3 stuks', 3, 'pc'], ['per stuk', 1, 'pc'], ['12 stuks', 12, 'pc'], ['500 g', 0.5, 'kg'], ['ca. 1006 g', 1.006, 'kg'], ['5 kilo', 5, 'kg'], ['Per kilo', 1, 'kg'], ['Halve kilo', 0.5, 'kg'],
  ['1 l', 1, 'l'], ['1,5 l', 1.5, 'l'], ['1 liter', 1, 'l'], ['1000 ml', 1, 'l'], ['425 ml', 0.425, 'l'],
  ['12 x 0,33 l', 3.96, 'l'], ['12x100 ml', 1.2, 'l'], ['6 x 1.5 L', 9, 'l'], ['4 x 90 g', 0.36, 'kg'], ['2 x 100 g', 0.2, 'kg'], ['4 x 2.4 liter', 9.6, 'l'], ['8 x 0,25 l', 2, 'l'], ['430 gram.', 0.43, 'kg'],
])('parseSize %s', (text, size, unit) => expect(parseSize(text)).toEqual({ sizeNorm: size, unit }));
test.each(['Tros', '24 wasbeurten', '', null, undefined])('parseSize %s has no size', (t) => expect(parseSize(t as string)).toEqual({ sizeNorm: null, unit: null }));

test('productSize: a multipack in the title beats the single unit in the subtitle; otherwise the subtitle, then the title tail', () => {
  expect(productSize('Campina Langlekker Halfvolle Melk Multipack Mini\'s 6 x 200 ml', '200 ml')).toEqual({ sizeNorm: 1.2, unit: 'l' });
  expect(productSize('Jumbo Gevulde Eieren Kerrie 4 Stuks', '105 g')).toEqual({ sizeNorm: 0.105, unit: 'kg' });
  expect(productSize('Jumbo Kipfilet 800 g', '')).toEqual({ sizeNorm: 0.8, unit: 'kg' });
  expect(productSize('Jumbo Kip Filetblokjes ca. 350g', '')).toEqual({ sizeNorm: 0.35, unit: 'kg' });
  expect(productSize('Campina Langlekker halfvolle melk 12 x  1 L', '12 x 1 liter')).toEqual({ sizeNorm: 12, unit: 'l' });
  expect(productSize('Jumbo Dole Bananen 5 Stuks', '')).toEqual({ sizeNorm: 5, unit: 'pc' });
  expect(productSize('Jumbo Fruit Pakket', '')).toEqual({ sizeNorm: null, unit: null });
});

// A date with no year: the end is the year nearest today, the start the latest year not after the end.
test('resolveDays', () => {
  const now = new Date('2026-10-05T10:00:00Z');
  expect(resolveDays({ d: 30, m: 9 }, { d: 6, m: 10 }, now)).toEqual({ from: '2026-09-30', until: '2026-10-06' });
  expect(resolveDays({ d: 7, m: 1 }, { d: 29, m: 12 }, now)).toEqual({ from: '2026-01-07', until: '2026-12-29' });
  expect(resolveDays({ d: 28, m: 12 }, { d: 3, m: 1 }, now)).toEqual({ from: '2026-12-28', until: '2027-01-03' });
  expect(resolveDays({ d: 5, m: 10 }, null, now)).toEqual({ from: '2026-10-05', until: null });
  expect(resolveDays(null, null, now)).toEqual({ from: null, until: null });
});
