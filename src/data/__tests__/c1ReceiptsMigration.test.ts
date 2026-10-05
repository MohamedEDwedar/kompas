import { applyMigration, dbAt } from './migrateTo';

const ID = 37;
function seed() {
  const { raw } = dbAt(ID - 1);
  const x = (sql: string) => raw.exec(sql);
  x(`insert into accounts (id, provider, name, currency, role, in_budget, created_at) values (1, 'camt', 'x', 'EUR', 'current', 1, 'now')`);
  x(`insert into categories (id, key, name, kind) values (900, 'kleding', 'Kleding', 'variable'), (901, 'overig', 'Overig', 'variable')`);
  const tx = (id: number, cents: number, source: string, hash: string, extra = '') => x(`insert into transactions (id, account_id, booking_date, amount_cents, description_raw, merchant_key, display_name, source, dedupe_hash, created_at${extra ? ', category_id' : ''}) values (${id}, 1, '2026-09-12', ${cents}, 'd', 'name:bol com', 'bol.com', '${source}', '${hash}', 'now'${extra ? `, ${extra}` : ''})`);
  tx(10, -6150, 'camt', 'bank10');          // the bank debit of purchase 1
  tx(11, -4000, 'manual', 'purchase:2');    // purchase 2's placeholder (pending)
  tx(12, -10300, 'manual', 'purchase:3', '900'); // purchase 3: pay later, its spend row
  const p = (id: number, hash: string, status: string, txId: number | null, extra = '') => x(`insert into purchases (id, source, merchant, merchant_key, order_id, purchased_at, total_cents, payment_method, category_id, status, transaction_id, dedupe_hash, created_at, origin${extra ? ', ' + extra.split('=')[0] : ''}) values (${id}, 'mail', 'bol.com', 'name:bol com', 'O${id}', '2026-09-11', ${[0, 6150, 4000, 10300, 999, 777][id]}, 'ideal', null, '${status}', ${txId ?? 'null'}, '${hash}', '2026-09-11T10:00:00Z', 'own'${extra ? ', ' + extra.split('=')[1] : ''})`);
  p(1, 'mail:name:bol com|O1|6150|2026-09-11', 'matched', 10);
  p(2, 'mail:name:bol com|O2|4000|2026-09-11', 'pending', 11);
  p(3, 'mail:name:bol com|O3|10300|2026-09-11', 'matched', 12);
  p(4, 'mail:name:bol com|O4|999|2026-09-11', 'dismissed', null);
  p(5, 'mail:name:bol com|O5|777|2026-09-11', 'refunded', null, `refunded_at='2026-09-14'`);
  x(`update purchases set liability_id = 1 where id = 3`);
  x(`insert into purchases (id, source, merchant, merchant_key, purchased_at, total_cents, status, origin, member_id, share_id, created_at) values (6, 'manual', 'Lidl', 'member:abc', '2026-09-01', 500, 'pending', 'member', 'sara', 'abc', 'now')`);
  x(`insert into purchases (id, source, merchant, merchant_key, purchased_at, total_cents, status, transaction_id, dedupe_hash, created_at, origin) values (7, 'manual', 'x', 'k', '2026-09-01', 100, 'matched', 10, 'split-tx:10', 'now', 'own')`);
  x(`insert into purchase_items (purchase_id, name, qty, line_total_cents, item_kind) values (1, 'Desk lamp', 1, 4650, 'household'), (1, 'Batteries', 2, 1500, 'bogus'), (5, 'Cable', 1, 777, null)`);
  x(`insert into liabilities (id, label, provider, opening_balance_cents, current_balance_cents, updated_at) values (1, 'Klarna', 'klarna', 10300, 10300, 'now')`);
  x(`insert into liability_purchases (id, liability_id, merchant, amount_cents, plan, instalments, remaining_cents, source, transaction_id, created_at) values (1, 1, 'bol.com', 10300, 'in_3', 3, 10300, 'mail', 12, '2026-09-11T10:00:00Z')`);
  x(`insert into mail_messages (id, mail_account_id, message_id, sender, subject, received_at, purchase_id) values (1, 1, 'a', 's', 'sub', 'now', 1), (2, 1, 'b', 's', 'sub', 'now', 4)`);
  x(`insert into share_links (entity_type, local_id, share_id) values ('purchase', 1, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'), ('purchase', 6, 'abc')`);
  x(`insert into share_splits (id, share_id, kind, attached_id, label, amount_cents, payer_id, mode, purchase_share_id) values (1, 'sp1', 'purchase', 1, 'bol.com', 6150, 'me', 'equal', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'), (2, 'sp2', 'purchase', 2, 'bol.com', 4000, 'me', 'equal', null)`);
  x(`insert into alerts (kind, dedupe_key, payload_json, severity, created_at) values ('payment_method_question', 'pm1', '{}', 'info', 'now'), ('refund_received', 'rr1', '{}', 'info', 'now')`);
  return raw;
}
const all = (raw: ReturnType<typeof seed>, sql: string) => raw.prepare(sql).all() as Record<string, any>[];

test('0037 turns own mail purchases into receipts', () => {
  const raw = seed();
  applyMigration(raw, ID);
  const rc = all(raw, `select * from receipts order by id`);
  expect(rc.map((r) => r.external_id)).toEqual(['mail:name:bol com|O1|6150|2026-09-11', 'mail:name:bol com|O2|4000|2026-09-11', 'mail:name:bol com|O3|10300|2026-09-11', 'mail:name:bol com|O5|777|2026-09-11']);
  const byOrder = Object.fromEntries(rc.map((r) => [r.order_id, r]));
  // bank-linked: both ways
  expect(byOrder.O1).toMatchObject({ source: 'mail', status: 'confirmed', transaction_id: 10, match_confidence: 1, payment_method: 'ideal', total_cents: 6150 });
  expect((all(raw, `select receipt_id r from transactions where id = 10`)[0]).r).toBe(byOrder.O1.id);
  // pending: unlinked, placeholder gone
  expect(byOrder.O2.transaction_id).toBeNull();
  expect(all(raw, `select id from transactions where id = 11`)).toEqual([]);
  // pay later: spend row kept, renamed, linked; the liability purchase points at the receipt
  expect(byOrder.O3.transaction_id).toBe(12);
  expect(all(raw, `select dedupe_hash h from transactions where id = 12`)[0].h).toBe(`receipt:${byOrder.O3.id}`);
  expect(all(raw, `select receipt_id r from liability_purchases`)[0].r).toBe(byOrder.O3.id);
  // refunded keeps its day; dismissed is a tombstone, not a receipt
  expect(byOrder.O5.refunded_at).toBe('2026-09-14');
  expect(all(raw, `select key from settings where key like 'receipt.dismissed.%'`).map((s) => s.key)).toEqual(['receipt.dismissed.mail:name:bol com|O4|999|2026-09-11']);
  // lines: copied, an unknown kind becomes null
  expect(all(raw, `select name, qty, line_total_cents l, item_kind k, name_norm n from receipt_items where receipt_id = ${byOrder.O1.id} order by id`)).toEqual([
    { name: 'Desk lamp', qty: 1, l: 4650, k: 'household', n: '' }, { name: 'Batteries', qty: 2, l: 1500, k: null, n: '' },
  ]);
  // the old rows are gone, member rows and the split anchor stay
  expect(all(raw, `select id from purchases order by id`).map((p) => p.id)).toEqual([6, 7]);
  expect(all(raw, `select * from purchase_items`)).toEqual([]);
  // mail messages follow; a dismissed one lets go
  expect(all(raw, `select purchase_id p from mail_messages order by id`).map((m) => m.p)).toEqual([byOrder.O1.id, null]);
});

test('0037 re-points shares and splits and acknowledges the dropped questions', () => {
  const raw = seed();
  applyMigration(raw, ID);
  const o1 = all(raw, `select id from receipts where order_id = 'O1'`)[0].id;
  expect(all(raw, `select entity_type t, local_id l, share_id s from share_links order by share_id`)).toEqual([
    { t: 'receipt', l: o1, s: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }, { t: 'purchase', l: 6, s: 'abc' },
  ]);
  const anchor = all(raw, `select id from purchases where dedupe_hash = 'split-tx:10'`)[0].id; // the existing anchor (INSERT OR IGNORE keeps one)
  expect(all(raw, `select id, attached_id a, purchase_share_id p from share_splits order by id`)).toEqual([
    { id: 1, a: anchor, p: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }, { id: 2, a: null, p: null },
  ]);
  expect(all(raw, `select kind, acknowledged_at is not null a from alerts order by id`)).toEqual([{ kind: 'payment_method_question', a: 1 }, { kind: 'refund_received', a: 0 }]);
});
