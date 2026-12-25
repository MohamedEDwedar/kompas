import { applyMigration, dbAt } from './migrateTo';
import migrations from '../migrations/migrations';

test('0047 adds the table of the translations and an empty text_source, and touches nothing that is there', () => {
  const { raw } = dbAt(46); // 0045, or 0046 when that is in
  raw.prepare("insert into accounts (id, iban, provider, name, created_at) values (1, 'NL00ABNA0000001234', 'camt', 'a', 't')").run();
  raw.prepare("insert into transactions (account_id, booking_date, amount_cents, description_raw, merchant_key, source, dedupe_hash, created_at) values (1, '2026-09-12', -1000, 'Omschrijving: Huur september', 'k', 'camt', 'h1', 't')").run();
  const before = raw.prepare('select * from transactions').get() as Record<string, unknown>;
  applyMigration(raw, 47);
  expect(raw.prepare('select * from transactions').all()).toEqual([{ ...before, text_source: null }]);
  expect(raw.prepare('select count(*) n from text_translations').get()).toEqual({ n: 0 });
  // Five statements and no data: a table, its two indexes, a column and its index.
  const sql = (migrations.migrations as Record<string, string>).m0047.split('--> statement-breakpoint').map((s) => s.trim().split('\n')[0]);
  expect(sql.map((s) => /^(CREATE TABLE|CREATE UNIQUE INDEX|CREATE INDEX|ALTER TABLE) `(\w+)`/.exec(s)?.slice(1).join(' '))).toEqual([
    'CREATE TABLE text_translations', 'CREATE UNIQUE INDEX text_translations_key_idx', 'CREATE INDEX text_translations_open_idx', 'ALTER TABLE transactions', 'CREATE INDEX transactions_text_source_idx',
  ]);
});
