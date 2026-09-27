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
