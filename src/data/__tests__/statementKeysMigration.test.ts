import { makeTestDb } from './testDb';
import migrations from '../migrations/migrations';
import { rekeyLegacyRows } from '../repos/import';

// 0022 on a phone that imported before the revisit: the statement keys replace the old hashes, and the rows the old
// card-line reader named after the whole line open again, while an owner-filed row stays as it is.
test('0022 reopens badly named rows; the next import re-keys the old hashes', async () => {
  const { raw, db } = makeTestDb();
  raw.exec(`insert into accounts (id, iban, provider, currency, name, role, in_budget, created_at) values (1, 'NL91ABNA0417164300', 'camt', 'EUR', 'x', 'current', 1, 'now')`);
  raw.exec(`insert into categories (id, key, name, kind) values (900, 'testcat', 'Test', 'variable')`);
  const tx = (id: number, date: string, cents: number, key: string, extra = '') => raw.exec(`insert into transactions (id, account_id, booking_date, amount_cents, description_raw, merchant_key, source, dedupe_hash, created_at, category_id, category_source${extra ? ', counterparty_name, counterparty_iban' : ''})
    values (${id}, 1, '${date}', ${cents}, 'd', '${key}', 'camt', 'old${id}', 'now', 900, ${id === 4 ? "'manual'" : "'llm'"}${extra})`);
  tx(1, '2026-06-01', -300, 'name:BEA GOOGLE PAY HEMA VEGHEL NR 1K691C 06.');
  tx(2, '2026-06-01', -300, 'name:BEA GOOGLE PAY HEMA VEGHEL NR X4P98J 04.');
  tx(3, '2026-06-01', -9300, 'iban:NL04ADYB2017400157', ", 'Wise', 'NL04ADYB2017400157'");
  tx(4, '2026-06-02', -500, 'name:BEA BETAALPAS LIDL VEGHEL NR 06.06.26 VE');
  tx(5, '2026-06-02', -6549, 'iban:NL83INGB0000325513', ", 'KPN - Mobiel', 'NL83INGB0000325513'");
  for (const stmt of (migrations.migrations as Record<string, string>).m0022.split('--> statement-breakpoint')) raw.exec(stmt);
  expect(await rekeyLegacyRows(db)).toBe(5);
  const rows = raw.prepare('select id, dedupe_hash h, merchant_key k, category_id c from transactions order by id').all() as { id: number; h: string; k: string; c: number | null }[];
  expect(rows.map((r) => r.h)).toEqual([
    'stmt:NL91ABNA0417164300|2026-06-01|-300|0', 'stmt:NL91ABNA0417164300|2026-06-01|-300|1', 'stmt:NL91ABNA0417164300|2026-06-01|-9300|0',
    'stmt:NL91ABNA0417164300|2026-06-02|-500|0', 'stmt:NL91ABNA0417164300|2026-06-02|-6549|0',
  ]);
  expect(rows.map((r) => [r.k, r.c])).toEqual([['', null], ['', null], ['', null], ['name:BEA BETAALPAS LIDL VEGHEL NR 06.06.26 VE', 900], ['iban:NL83INGB0000325513', 900]]);
});
