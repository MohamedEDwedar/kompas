import { getTableColumns, getTableName } from 'drizzle-orm';
import * as schema from '../schema';
import { makeTestDb } from './testDb';

const EXPECTED = ['accounts','categories','transactions','merchant_rules','receipts','receipt_items','item_kind_cache','income_sources','commitments','provisions','budgets','goals','cycles','bank_connections','sync_runs','alerts','wishlist','liabilities','reference_budgets','calendar_events','health_scores','cash_log','settings'];

test('every §6 table exists with the reference name', () => {
  const names = Object.values(schema).filter((t: any) => t && typeof t === 'object' && Symbol.for('drizzle:Name') in t).map((t: any) => getTableName(t));
  for (const n of EXPECTED) expect(names).toContain(n);
});
test('contracts are gone: they are fixed costs now', () => {
  const { raw } = makeTestDb();
  expect(raw.prepare("select name from sqlite_master where name = 'contracts'").all()).toEqual([]);
});
test('money columns are integers named *_cents', () => {
  const cols = getTableColumns(schema.transactions);
  expect(cols.amountCents.columnType).toBe('SQLiteInteger');
  expect(cols.dedupeHash.isUnique).toBe(true);
});

// Phase 2 Task 1: recurring detection keys and the last date a candidate was seen.
test('recurring detection columns exist', () => {
  for (const t of [schema.commitments, schema.incomeSources]) {
    expect(getTableColumns(t).merchantKey).toBeDefined();
    expect(getTableColumns(t).lastSeen).toBeDefined();
  }
});

// Phase 5 Task 1: bank_connections replaces bank_sessions; every account may belong to one connection.
test('bank_connections exists, bank_sessions is gone, accounts name their connection and kind', () => {
  const names = Object.values(schema).filter((t: any) => t && typeof t === 'object' && Symbol.for('drizzle:Name') in t).map((t: any) => getTableName(t));
  expect(names).toContain('bank_connections');
  expect(names).not.toContain('bank_sessions');
  const cols = getTableColumns(schema.accounts);
  expect(cols.connectionId).toBeDefined();
  expect(cols.role.default).toBe('current');
  expect(cols.role.enumValues).toEqual(['current', 'savings', 'card', 'credit', 'other']);
});

test('Clarity C1 columns exist after the migrations', () => {
  const { raw } = makeTestDb();
  const cols = (t: string) => (raw.prepare(`pragma table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
  expect(cols('receipts')).toEqual(expect.arrayContaining(['order_id', 'message_ref', 'refunded_at', 'payment_method', 'private']));
  expect(cols('commitments')).toEqual(expect.arrayContaining(['type', 'start_date', 'end_date', 'notice_days', 'notes', 'amount_unknown', 'provider']));
  expect(cols('liabilities')).toContain('balance_source');
  expect(cols('liability_purchases')).toContain('receipt_id');
  // A liability starts derived; a commitment with no contract facts has nulls.
  raw.exec(`insert into liabilities (label, provider, opening_balance_cents, current_balance_cents, updated_at) values ('Klarna', 'klarna', 0, 0, 'now')`);
  expect((raw.prepare('select balance_source s from liabilities').get() as { s: string }).s).toBe('derived');
});
