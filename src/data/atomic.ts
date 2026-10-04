import { sql } from 'drizzle-orm';
import type { Db } from './db';

/** How a driver starts and ends a transaction. */
export interface TxControl { begin(): Promise<void>; commit(): Promise<void>; rollback(): Promise<void> }

// Native registers its own (src/data/db.ts): drizzle's expo-sqlite session runs every statement through `prepareSync`,
// and transaction-control statements cannot be prepared, so `db.run(sql`BEGIN`)` throws there. Web (sql.js) and the
// tests (better-sqlite3) accept it, and are the default.
const control = new WeakMap<object, TxControl>();
export const registerTxControl = (db: object, c: TxControl): void => { control.set(db, c); };

const viaRun = (db: Db): TxControl => ({
  begin: async () => { await db.run(sql`BEGIN`); },
  commit: async () => { await db.run(sql`COMMIT`); },
  rollback: async () => { await db.run(sql`ROLLBACK`); },
});

// One at a time: a second BEGIN inside an open transaction fails.
let queue: Promise<unknown> = Promise.resolve();

/**
 * Runs `fn` as one SQLite transaction on this connection: all its writes land or none do. Calls are serialised.
 * ponytail: every other writer on the connection while `fn` awaits joins the transaction (and is rolled back with it);
 * keep `fn` short and write-only. A per-connection exclusive handle is the upgrade if that bites.
 */
export function atomic<T>(db: Db, fn: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const tx = control.get(db) ?? viaRun(db);
    await tx.begin();
    try {
      const r = await fn();
      await tx.commit();
      return r;
    } catch (e) {
      try { await tx.rollback(); } catch { /* the original error is the one to report */ }
      throw e;
    }
  });
  queue = run.catch(() => undefined);
  return run;
}
