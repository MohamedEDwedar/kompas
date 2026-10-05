import { applyMigration, dbAt } from './migrateTo';

test('a database that still has contracts keeps their facts on the fixed costs when the table goes', () => {
  const { raw } = dbAt(37);
  raw.exec(`insert into categories (id, key, name, kind) values (1, 'energie', 'Energie', 'fixed')`);
  raw.exec(`insert into commitments (id, label, amount_cents, cadence, due_day, category_id, confirmed, active) values (1, 'Energie · Eneco', 14500, 'monthly', 1, 1, 1, 1)`);
  raw.exec(`insert into contracts (id, label, kind, provider, commitment_id, end_date, notice_days, active) values (1, 'Energie · Eneco', 'energie', 'Eneco', 1, '2027-03-01', 30, 1)`);
  applyMigration(raw, 38);
  applyMigration(raw, 39);
  applyMigration(raw, 40);
  expect(raw.prepare(`select type, provider, end_date e, notice_days n from commitments`).all()).toEqual([{ type: 'energy', provider: 'Eneco', e: '2027-03-01', n: 30 }]);
  expect(raw.prepare(`select name from sqlite_master where name = 'contracts'`).all()).toEqual([]);
});
