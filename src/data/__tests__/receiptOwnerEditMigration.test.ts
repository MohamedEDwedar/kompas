import { applyMigration, dbAt } from './migrateTo';

test('0043 adds owner_edited_at to the receipts already stored, empty, and keeps them', () => {
  const { raw } = dbAt(42);
  raw.prepare("insert into receipts (source, external_id, merchant, purchased_at, total_cents, raw_json, order_id, status, created_at) values ('mail', 'mail:name:bol|1|100|2026-09-01', 'bol', '2026-09-01', 100, '{}', '1', 'confirmed', '2026-09-01T10:00:00Z')").run();
  raw.prepare("insert into receipt_items (receipt_id, name, line_total_cents) values (1, 'Lamp', 100)").run();
  applyMigration(raw, 43);
  expect(raw.prepare('select merchant, total_cents, order_id, owner_edited_at from receipts').all()).toEqual([{ merchant: 'bol', total_cents: 100, order_id: '1', owner_edited_at: null }]);
  expect(raw.prepare('select count(*) as n from receipt_items').get()).toEqual({ n: 1 });
});
