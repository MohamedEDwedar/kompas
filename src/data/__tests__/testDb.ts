import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { schema } from '../schema';
import type { Db } from '../db';
import migrations from '../migrations/migrations';

/*
 * Shared test database: the same migrations the app runs, against better-sqlite3 with foreign keys on.
 * expo-sqlite has no Node build, so there is no shim here — tests exercise the real SQL, not a mock.
 * Applies every migration in journal order (not just m0000) — src/data/db.web.ts had the same bug.
 */
const bundle = migrations.migrations as Record<string, string>;

export function makeTestDb() {
  const raw = new Database(':memory:');
  raw.pragma('foreign_keys = ON');
  for (const entry of migrations.journal.entries) {
    const key = `m${String(entry.idx).padStart(4, '0')}`;
    for (const stmt of bundle[key].split('--> statement-breakpoint')) raw.exec(stmt);
  }
  return { raw, db: drizzle(raw, { schema }) as unknown as Db };
}
