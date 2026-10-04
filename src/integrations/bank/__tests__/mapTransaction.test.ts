import fs from 'node:fs';
import { bankTransactionToRow } from '../mapTransaction';
import { mapTransaction } from '../providers/enablebanking/map';
import { dedupeHash } from '@/integrations/import';

const fx = (n: string) => JSON.parse(fs.readFileSync(`tests/fixtures/enablebanking/${n}.json`, 'utf8'));
const acct = { id: 1, iban: 'NL00ABNA0000001234', aspspName: 'ABN AMRO' };
const now = new Date('2026-09-13T12:00:00Z');
// The wire transaction through the adapter's mapper, then into the row.
const mapEbTransaction = (t: Parameters<typeof mapTransaction>[0], a: typeof acct, n: Date) => { const x = mapTransaction(t); return x && bankTransactionToRow(x, a, 'enablebanking', n); };

test('DBIT becomes negative cents parsed from the string amount', () => {
  const t = { ...fx('accounts-transactions-p1').transactions[0], transaction_amount: { amount: '67.42', currency: 'EUR' }, entry_reference: 'ref-1' };
  const row = mapEbTransaction(t, acct, now)!;
  expect([row.amountCents, row.source, row.externalRef, row.accountId, row.bookingDate, row.merchantKey, row.categoryId ?? null]).toEqual([-6742, 'enablebanking', 'ref-1', 1, '2026-09-12', '', null]);
});
test('CRDT stays positive; amounts without decimals or with one decimal are exact', () => {
  const t = fx('accounts-transactions-p1').transactions[1];
  expect(mapEbTransaction(t, acct, now)!.amountCents).toBe(245000);
  expect(mapEbTransaction({ ...t, transaction_amount: { amount: '5', currency: 'EUR' } }, acct, now)!.amountCents).toBe(500);
  expect(mapEbTransaction({ ...t, transaction_amount: { amount: '0.5', currency: 'EUR' } }, acct, now)!.amountCents).toBe(50);
  expect(mapEbTransaction({ ...t, transaction_amount: { amount: '1234.567', currency: 'EUR' } }, acct, now)).toBeNull(); // sub-cent: refused, never rounded
});
test('pending rows are skipped', () => {
  expect(mapEbTransaction(fx('accounts-transactions-p2').transactions[1], acct, now)).toBeNull();
});
test('counterparty from the structured fields; the hash is the CAMT one keyed by the bank reference', () => {
  const row = mapEbTransaction(fx('accounts-transactions-p1').transactions[1], acct, now)!;
  expect([row.counterpartyName, row.counterpartyIban]).toEqual(['WERKGEVER B.V.', 'NL00RABO0000077777']);
  expect(row.dedupeHash).toBe(dedupeHash({ iban: acct.iban, bookingDate: '2026-09-24', valueDate: '2026-09-24', amountCents: 245000, currency: 'EUR', counterpartyName: 'WERKGEVER B.V.', counterpartyIban: 'NL00RABO0000077777', descriptionRaw: row.descriptionRaw, externalRef: row.externalRef ?? null, needsReview: false }));
});
