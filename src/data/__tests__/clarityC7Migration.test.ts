import migrations from '../migrations/migrations';
import { applyMigration, dbAt } from './migrateTo';

// Clarity C7: 0046 only adds columns to the wishes and the goals, all of them empty. What is on a phone keeps its meaning.
const ID = 46;
type Row = Record<string, unknown>;

function old() {
  const { raw } = dbAt(ID - 1);
  raw.exec(`insert into goals (id, label, target_cents, monthly_contribution_cents, is_buffer, active) values (1, 'Buffer', 100000, 20000, 1, 1), (2, 'Vakantie', 200000, 25000, 0, 1);
    insert into wishlist (id, label, amount_cents, created_at, decide_after, status, decided_at) values
      (1, 'Sneakers', 8000, '2026-10-01T10:00:00.000Z', '2026-10-08', 'parked', null), (2, 'Jas', 12000, '2026-09-01T10:00:00.000Z', '2026-09-08', 'bought', '2026-09-09T10:00:00.000Z')`);
  return raw;
}
const rows = (raw: ReturnType<typeof old>, table: string) => raw.prepare(`select * from ${table} order by id`).all() as Row[];

test('0046 leaves every wish and goal as it was, with the new columns empty', () => {
  const raw = old();
  const before = { wishes: rows(raw, 'wishlist'), goals: rows(raw, 'goals') };
  applyMigration(raw, ID);
  expect(rows(raw, 'wishlist')).toEqual(before.wishes.map((w) => ({ ...w, fits_on: null, your_cents: null, goal_id: null, saved_cents: null })));
  expect(rows(raw, 'goals')).toEqual(before.goals.map((g) => ({ ...g, starts_on: null })));
  expect(raw.prepare('pragma foreign_key_check').all()).toEqual([]);
});

test('0046 has five columns and no statement on data, so it runs on any phone', () => {
  const sql = (migrations.migrations as Record<string, string>)[`m00${ID}`].split('--> statement-breakpoint').map((s) => s.trim());
  expect(sql).toHaveLength(5);
  for (const s of sql) expect(s).toMatch(/^ALTER TABLE `(wishlist|goals)` ADD `\w+` (text|integer);$/);
});

test('a goal can go before its wish, as "Reset plan" deletes them, with foreign keys on', () => {
  const raw = old();
  applyMigration(raw, ID);
  raw.exec('update wishlist set goal_id = 2 where id = 1; delete from goals; delete from wishlist');
  expect([rows(raw, 'goals'), rows(raw, 'wishlist')]).toEqual([[], []]);
});
