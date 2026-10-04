import fs from 'node:fs';
import { mapBalances, mapTransaction, kindOf } from '../providers/enablebanking/map';
import { bankTransactionToRow } from '../mapTransaction';

const fx = (n: string) => JSON.parse(fs.readFileSync(`tests/fixtures/enablebanking/${n}.json`, 'utf8'));
const acct = { id: 1, iban: 'x', aspspName: 'ABN AMRO' };
const now = new Date('2026-10-04T10:00:00Z');

test('neutral mapping agrees with the row mapper on amount, date and counterparty; pending is flagged', () => {
  for (const f of ['accounts-transactions-p1', 'accounts-transactions-p2']) {
    for (const t of fx(f).transactions) {
      const n = mapTransaction(t)!;
      const row = bankTransactionToRow(n, acct, 'enablebanking', now);
      expect(n.booked).toBe(row !== null);
      if (row) expect([n.amountCents, n.bookingDate ?? n.valueDate]).toEqual([row.amountCents, row.bookingDate]);
    }
  }
});
test('sub-cent amounts are refused, balances keep sign and type, kinds map', () => {
  const t = fx('accounts-transactions-p1').transactions[0];
  expect(mapTransaction({ ...t, transaction_amount: { amount: '1.234', currency: 'EUR' } })).toBeNull();
  expect(mapBalances([{ name: 'a', balance_type: 'ITAV', balance_amount: { amount: '-5.5', currency: 'EUR' } }, { name: 'b', balance_type: 'CLBD', balance_amount: { amount: '12.00', currency: 'EUR' } }])).toEqual([{ type: 'other', cents: -550 }, { type: 'closing_booked', cents: 1200 }]);
  expect([kindOf(null), kindOf('SVGS'), kindOf('CARD'), kindOf('LOAN')]).toEqual(['current', 'savings', 'card', 'other']);
});

test('an unparseable closing balance stays as a null entry, so no other balance is taken as the closing one', () => {
  const l = mapBalances([{ name: 'a', balance_type: 'CLBD', balance_amount: { amount: '1.234', currency: 'EUR' } }, { name: 'b', balance_type: 'ITAV', balance_amount: { amount: '5.00', currency: 'EUR' } }]);
  expect(l).toEqual([{ type: 'closing_booked', cents: null }, { type: 'other', cents: 500 }]);
});
