import { sql } from 'drizzle-orm';
import type { Db } from './db';
import { log } from '@/lib/log';

/**
 * Performance A: `PRAGMA optimize` (plain SQL on every driver: expo-sqlite, sql.js, better-sqlite3) refreshes the
 * planner's statistics (sqlite_stat1) for the tables whose indexes a query used since the last run and that changed
 * enough to matter; with `analysis_limit` each ANALYZE reads a bounded sample, so the run is a few milliseconds. Called
 * after the migrations (deferred past the first paint), after an import and after a sync that brought rows in.
 */
export async function optimizeDb(db: Db): Promise<void> {
  try {
    await db.run(sql`PRAGMA analysis_limit = 400`);
    await db.run(sql`PRAGMA optimize`);
  } catch (e) {
    log.warn('optimize failed', String(e).slice(0, 120));
  }
}
