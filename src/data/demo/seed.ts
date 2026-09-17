import { is, sql } from 'drizzle-orm';
import { SQLiteTable } from 'drizzle-orm/sqlite-core';
import { schema } from '../schema';
import type { Db } from '../db';
import { fixture, type Fixture } from './fixture';
import { states, type DemoState } from './states';

/**
 * Insert order: parents before children. Deletes run in the reverse order, and the whole thing sits inside
 * one transaction with `PRAGMA defer_foreign_keys = ON`, because transactions <-> receipts point both ways.
 */
const ORDER = [
  'categories', 'accounts', 'merchantRules', 'incomeSources', 'commitments', 'provisions', 'budgets', 'goals',
  'cycles', 'receipts', 'transactions', 'receiptItems', 'liabilities', 'contracts', 'wishlist', 'alerts',
  'referenceBudgets', 'calendarEvents', 'healthScores', 'cashLog', 'itemKindCache', 'bankSessions', 'syncRuns',
  'settings',
] as const satisfies readonly (keyof typeof schema)[];

// SQLite binds one variable per column; chunk so a wide table never approaches the limit.
const CHUNK = 25;

export async function seedDemo(db: Db, state: DemoState | null): Promise<void> {
  const data: Fixture = state ? states[state](fixture) : fixture;
  await db.transaction(async (tx) => {
    await tx.run(sql`PRAGMA defer_foreign_keys = ON`);
    for (const name of [...ORDER].reverse()) {
      const table = schema[name];
      if (!is(table, SQLiteTable)) continue;
      await tx.run(sql`DELETE FROM ${table}`);
    }
    for (const name of ORDER) {
      const table = schema[name];
      if (!is(table, SQLiteTable)) continue;
      const rows = data[name] as object[] | undefined;
      for (let i = 0; rows && i < rows.length; i += CHUNK) {
        await tx.insert(table).values(rows.slice(i, i + CHUNK) as never);
      }
    }
  });
}
