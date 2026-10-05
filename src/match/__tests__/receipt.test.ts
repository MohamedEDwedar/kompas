import cases from '../../../tests/fixtures/receipts/match.json';
import { matchReceipt } from '../receipt';
import { levenshtein } from '@/normalise/item';

for (const c of cases) test(c.name, () => { expect(matchReceipt(c.receipt, c.candidates, new Date(c.now))).toEqual(c.expected); });

test('levenshtein', () => {
  expect(levenshtein('lidl', 'lidl')).toBe(0);
  expect(levenshtein('jumbo', 'jumb')).toBe(1);
  expect(levenshtein('kitten', 'sitting')).toBe(3);
  expect(levenshtein('', 'abc')).toBe(3);
});

// An intermediary's row (Adyen, Mollie...) names the shop in its description, not its name (mail receipts, C1).
describe('a payment intermediary counts as a name match', () => {
  const adyen = { id: 9, bookingDate: '2026-09-12', amountCents: -22900, merchantKey: 'name:adyen', displayName: 'Adyen', receiptId: null, counterpartyName: 'Adyen N.V.', descriptionRaw: 'Adyen NV Coolblue bestelling' };
  const now = new Date('2026-09-13T12:00:00+02:00');
  test('the shop named in the description: confidence 1, even beside another amount match', () => {
    const other = { ...adyen, id: 10, merchantKey: 'name:foo', displayName: 'Foo', counterpartyName: 'Foo', descriptionRaw: 'Foo' };
    expect(matchReceipt({ merchant: 'Coolblue', purchasedAt: '2026-09-11', totalCents: 22900 }, [adyen, other], now)).toEqual({ transactionId: 9, confidence: 1, alternatives: [] });
  });
  test('another shop is only the lone amount match, at 0.6', () => {
    expect(matchReceipt({ merchant: 'Zalando', purchasedAt: '2026-09-11', totalCents: 22900 }, [adyen], now)).toEqual({ transactionId: 9, confidence: 0.6, alternatives: [] });
  });
});
