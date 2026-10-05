import { receiptSourceLabel } from '../sourceLabel';

// Auto-record decision 5: every receipt shows where it came from.
const iso = (s: string) => `⁨${s}⁩`;
test.each([
  ['mail', { source: 'mail', merchant: 'bol.com', manual: false }, `Email · ${iso('bol.com')}`, `E-mail · ${iso('bol.com')}`],
  ['store (Lidl)', { source: 'lidl', merchant: 'Lidl', manual: false }, `Shop · ${iso('Lidl')}`, `Winkel · ${iso('Lidl')}`],
  ['store (Lidl, receipt names a branch)', { source: 'lidl', merchant: 'LIDL NL 0423 Utrecht', manual: false }, `Shop · ${iso('Lidl')}`, `Winkel · ${iso('Lidl')}`],
  ['store (AH)', { source: 'ah', merchant: 'Albert Heijn', manual: false }, `Shop · ${iso('Albert Heijn')}`, `Winkel · ${iso('Albert Heijn')}`],
  ['scan', { source: 'photo', merchant: 'Jumbo', manual: false }, 'Scan', 'Scannen'],
  ['by hand', { source: 'photo', merchant: '', manual: true }, 'Added by hand', 'Handmatig toegevoegd'],
] as const)('%s', (_n, r, en, nl) => {
  expect(receiptSourceLabel(r, 'en')).toBe(en);
  expect(receiptSourceLabel(r, 'nl')).toBe(nl);
});

test('Arabic keeps the shop or sender name isolated, so a Latin name does not reorder the sentence', () => {
  const mail = receiptSourceLabel({ source: 'mail', merchant: 'bol.com', manual: false }, 'ar');
  expect(mail).toBe(`بريد إلكتروني · ${iso('bol.com')}`);
  expect(receiptSourceLabel({ source: 'lidl', merchant: 'Lidl', manual: false }, 'ar')).toBe(`متجر · ${iso('Lidl')}`);
  expect(receiptSourceLabel({ source: 'photo', merchant: '', manual: true }, 'ar')).toBe('أُضيف يدويًا');
});

test('a store receipt shows the shop, never the app name', () => {
  for (const lang of ['en', 'nl', 'ar'] as const) {
    for (const [source, merchant] of [['lidl', 'Lidl'], ['ah', 'Albert Heijn'], ['jumbo', 'Jumbo']]) {
      const l = receiptSourceLabel({ source, merchant, manual: false }, lang);
      expect(l).toContain(merchant);
      expect(l).not.toMatch(/Plus/);
    }
  }
});
