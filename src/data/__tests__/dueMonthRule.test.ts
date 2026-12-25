import { dueMonthOf } from '@/engine/recurring';
import { addDays } from '@/lib/dateMath';
import { applyMigration, dbAt } from './migrateTo';

// Rulings T3-f and T3-i: detection gives a new cost its month by the rule migration 0045 used on the costs already stored.
test('detection and migration 0045 give the same month for every due day and every day of a leap year', () => {
  const { raw } = dbAt(44);
  raw.exec("insert into categories (id, key, name, kind) values (1, 'wonen', 'x', 'fixed')");
  const add = raw.prepare("insert into commitments (label, amount_cents, cadence, due_day, category_id, confirmed, active, last_seen) values ('x', 1, ?, ?, 1, 1, 1, ?)");
  const dueDays = [null, ...Array.from({ length: 31 }, (_, i) => i + 1)];
  raw.transaction(() => {
    for (const cadence of ['quarterly', 'yearly']) for (const day of dueDays) for (let n = 0; n < 366; n++) add.run(cadence, day, addDays('2028-01-01', n));
  })();
  applyMigration(raw, 45);
  const rows = raw.prepare('select due_day d, last_seen seen, due_month m from commitments').all() as { d: number | null; seen: string; m: number | null }[];
  expect(rows).toHaveLength(2 * 32 * 366);
  expect(rows.filter((r) => r.m !== dueMonthOf(r.d, r.seen))).toEqual([]);
  expect(new Set(rows.map((r) => r.m))).toEqual(new Set([null, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]));
});
