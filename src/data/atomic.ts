import { sql } from 'drizzle-orm';
import type { Db } from './db';

/**
 * Runs `fn` as one SQLite transaction on this connection: all its writes land or none do. Plain BEGIN/COMMIT so the same
 * code runs on expo-sqlite, the web driver and the test database (drizzle's own `transaction` is sync-only on
 * better-sqlite3). Not re-entrant: do not nest.
 * ponytail: other queries issued on the connection while `fn` awaits join the transaction; keep `fn` short and write-only.
 */
export async function atomic<T>(db: Db, fn: () => Promise<T>): Promise<T> {
  await db.run(sql`BEGIN`);
  try {
    const r = await fn();
    await db.run(sql`COMMIT`);
    return r;
  } catch (e) {
    try { await db.run(sql`ROLLBACK`); } catch { /* the original error is the one to report */ }
    throw e;
  }
}
