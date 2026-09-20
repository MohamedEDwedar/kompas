import { is, sql } from 'drizzle-orm';
import { SQLiteTable } from 'drizzle-orm/sqlite-core';
import { schema } from '../schema';
import type { Db } from '../db';
import { fixture, type Fixture } from './fixture';
import { states, type DemoState } from './states';

/**
 * Insert order: parents before children. Deletes run in the reverse order. A test asserts this covers every
 * table in the schema exactly once, so a new table cannot be silently left unseeded.
 */
export const ORDER = [
  'categories', 'accounts', 'merchantRules', 'incomeSources', 'commitments', 'provisions', 'budgets', 'goals',
  'cycles', 'receipts', 'transactions', 'receiptItems', 'liabilities', 'contracts', 'wishlist', 'alerts',
  'referenceBudgets', 'calendarEvents', 'healthScores', 'cashLog', 'itemKindCache', 'bankSessions', 'syncRuns',
  'settings',
] as const satisfies readonly (keyof typeof schema)[];

// SQLite binds one variable per column; chunk so a wide table never approaches the limit.
const CHUNK = 25;

/**
 * BEGIN/COMMIT by hand rather than `db.transaction`, so the whole seed is one atomic unit on both drivers:
 * the synchronous expo-sqlite driver commits a `transaction()` before an async callback resolves, and the
 * proxy driver used on web has no transaction support at all. `PRAGMA defer_foreign_keys` has to sit inside
 * the transaction (SQLite resets it at commit); it is what lets transactions and receipts point at each other.
 */
/**
 * Seeds run one at a time. React re-invokes effects in development, so two seeds can overlap, and the
 * second `BEGIN` then fails against the first's open transaction ("cannot start a transaction within a
 * transaction"). Web never showed this: its proxy driver has no transaction support and ignores BEGIN.
 * Serialising is enough because a seed is idempotent — it clears every table before inserting.
 */
let queue: Promise<unknown> = Promise.resolve();
export function seedDemo(db: Db, state: DemoState | null): Promise<void> {
  const run = queue.then(() => seedOnce(db, state), () => seedOnce(db, state));
  queue = run.catch(() => undefined); // a failed seed must not poison the ones after it
  return run;
}

async function seedOnce(db: Db, state: DemoState | null): Promise<void> {
  const data: Fixture = state ? states[state](fixture) : fixture;
  // The connection is cached for the life of the app (src/data/db.ts), so a transaction left open by
  // an earlier failure outlives that failure and makes every later BEGIN fail with "cannot start a
  // transaction within a transaction" until the app is restarted. Roll back first and ignore the
  // error the normal case raises (no transaction is open), so a seed can always recover on its own.
  // `db.run` throws synchronously on the sync drivers, so the call itself has to sit inside the try -
  // wrapping only its result (Promise.resolve(...).catch) never sees the throw.
  try { await db.run(sql`ROLLBACK`); } catch { /* the normal case: no transaction was open */ }
  await db.run(sql`BEGIN`);
  try {
    await db.run(sql`PRAGMA defer_foreign_keys = ON`);
    for (const name of [...ORDER].reverse()) {
      const table = schema[name];
      if (!is(table, SQLiteTable)) continue;
      await db.run(sql`DELETE FROM ${table}`);
    }
    for (const name of ORDER) {
      const table = schema[name];
      if (!is(table, SQLiteTable)) continue;
      const rows = data[name] as object[] | undefined;
      for (let i = 0; rows && i < rows.length; i += CHUNK) {
        await db.insert(table).values(rows.slice(i, i + CHUNK) as never);
      }
    }
    await db.run(sql`COMMIT`);
  } catch (e) {
    // Same synchronous-throw trap as above: a failed ROLLBACK here would both mask the real error and
    // leave the transaction open, which is what stranded the connection until the app was restarted.
    try { await db.run(sql`ROLLBACK`); } catch { /* keep the original failure, not this one */ }
    throw e;
  }
}
