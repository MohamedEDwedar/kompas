import { applyMigration, dbAt } from './migrateTo';

const ID = 39;
test('0039 assigns a balance source to every liability and removes the balance question', () => {
  const { raw } = dbAt(ID - 1);
  const x = (s: string) => raw.exec(s);
  x(`insert into accounts (id, provider, name, currency, role, in_budget, created_at) values (1, 'camt', 'x', 'EUR', 'current', 1, 'now')`);
  x(`insert into liabilities (id, label, provider, opening_balance_cents, current_balance_cents, updated_at) values
    (1, 'Klarna', 'klarna', 0, 0, 'now'),
    (2, 'Riverty', 'riverty', 25000, 25000, 'now'),
    (3, 'in3', 'in3', 30000, 20000, 'now'),
    (4, 'Afterpay', 'afterpay', 30000, 12345, 'now')`);
  x(`insert into liability_purchases (liability_id, merchant, amount_cents, plan, instalments, remaining_cents, source, created_at) values (3, 'a', 30000, 'in_3', 3, 30000, 'mail', 'now'), (4, 'b', 30000, 'in_3', 3, 30000, 'mail', 'now')`);
  x(`insert into transactions (id, account_id, booking_date, amount_cents, description_raw, merchant_key, source, dedupe_hash, created_at) values (1, 1, '2026-09-05', -10000, 'd', 'k', 'camt', 'h1', 'now')`);
  x(`insert into liability_payments (liability_id, transaction_id, amount_cents, date) values (3, 1, 10000, '2026-09-05')`);
  x(`insert into settings (key, value, updated_at) values ('liability.1.needsBalance', '1', 'now'), ('liability.2.needsBalance', '0', 'now'), ('payday', '24', 'now')`);
  x(`insert into alerts (kind, dedupe_key, payload_json, severity, created_at) values ('liability_needs_balance', 'liability_needs_balance:1', '{}', 'info', 'now'), ('liability_due', 'ld1', '{}', 'warn', 'now')`);
  applyMigration(raw, ID);
  const src = Object.fromEntries((raw.prepare('select id, balance_source s from liabilities').all() as { id: number; s: string }[]).map((r) => [r.id, r.s]));
  expect(src).toEqual({ 1: 'unknown', 2: 'owner', 3: 'derived', 4: 'owner' });
  expect((raw.prepare(`select key from settings order by key`).all() as { key: string }[]).map((s) => s.key)).toEqual(['payday']);
  expect((raw.prepare(`select kind, acknowledged_at is not null a from alerts order by id`).all() as { kind: string; a: number }[])).toEqual([{ kind: 'liability_needs_balance', a: 1 }, { kind: 'liability_due', a: 0 }]);
});
