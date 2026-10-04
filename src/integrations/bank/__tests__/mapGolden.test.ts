import fs from 'node:fs';
import { bankTransactionToRow } from '../mapTransaction';
import { mapTransaction } from '../providers/enablebanking/map';

// Every recorded transactions page through the mapper; rows.json was written from the pre-conversion code.
const dir = 'tests/fixtures/enablebanking';
const acct = { id: 1, iban: 'NL00ABNA0000001234', aspspName: 'ABN AMRO' };
const now = new Date('2026-10-04T10:00:00Z');
const mapEbTransaction = (t: Parameters<typeof mapTransaction>[0], a: typeof acct, n: Date) => { const x = mapTransaction(t); return x && bankTransactionToRow(x, a, 'enablebanking', n); };
const rows: Record<string, unknown[]> = {};
for (const f of fs.readdirSync(dir).filter((n) => /transactions.*\.json$/.test(n)).sort()) {
  rows[f] = JSON.parse(fs.readFileSync(`${dir}/${f}`, 'utf8')).transactions.map((t: never) => mapEbTransaction(t, acct, now));
}
const out = 'tests/fixtures/bank-golden/rows.json';
if (process.env.GOLDEN) fs.writeFileSync(out, JSON.stringify(rows, null, 1) + '\n');

test('mapped rows for the recorded pages', () => {
  expect(JSON.parse(JSON.stringify(rows))).toEqual(JSON.parse(fs.readFileSync(out, 'utf8')));
});
