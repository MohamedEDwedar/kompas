import { matchReceipt, type MatchCandidate } from '../receipt';
import { receiptSources } from '@/integrations/receipts/registry';

// Phase 7 Task 8: a store's aliases (its source in the registry) make its bank rows a name match.
const now = new Date('2026-09-13T12:00:00Z');
const c = (o: Partial<MatchCandidate>): MatchCandidate => ({ id: 1, bookingDate: '2026-09-12', amountCents: -1147, merchantKey: 'name:AH', displayName: null, receiptId: null, ...o });
const ah = receiptSources().find((s) => s.id === 'ah')!.merchantAliases;

test('an AH receipt matches "AH 1633" by its aliases, with full confidence', () => {
  const r = { merchant: 'Albert Heijn', purchasedAt: '2026-09-12', totalCents: 1147 };
  expect(matchReceipt(r, [c({})], now).confidence).toBe(0.6); // amount and date only
  expect(matchReceipt({ ...r, aliases: ah }, [c({})], now)).toEqual({ transactionId: 1, confidence: 1, alternatives: [] });
  expect(matchReceipt({ ...r, aliases: ah }, [c({ merchantKey: 'iban:NL00', displayName: 'AH to go 5012' })], now).confidence).toBe(1);
});

test('an alias is a whole word: "AH" does not match inside another name', () => {
  const r = { merchant: 'Albert Heijn', purchasedAt: '2026-09-12', totalCents: 1147, aliases: ah };
  const out = matchReceipt(r, [c({ id: 1, merchantKey: 'name:SHAHRAM KAPSALON' }), c({ id: 2, merchantKey: 'name:AH' })], now);
  expect(out).toEqual({ transactionId: 2, confidence: 1, alternatives: [] });
});

test('a Lidl receipt matches "LIDL 512 VEGHEL"', () => {
  const r = { merchant: 'Lidl', purchasedAt: '2026-09-12', totalCents: 3418, aliases: receiptSources().find((s) => s.id === 'lidl')!.merchantAliases };
  expect(matchReceipt(r, [c({ amountCents: -3418, merchantKey: 'name:LIDL', displayName: 'LIDL 512 VEGHEL' }), c({ id: 2, amountCents: -3418, merchantKey: 'name:JUMBO' })], now)).toEqual({ transactionId: 1, confidence: 1, alternatives: [] });
});
