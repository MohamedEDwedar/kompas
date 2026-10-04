import { useEffect, useState } from 'react';
import { drizzle, type ExpoSQLiteDatabase } from 'drizzle-orm/expo-sqlite';
import { migrate } from 'drizzle-orm/expo-sqlite/migrator';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import { backupDatabaseAsync, deserializeDatabaseAsync, openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';
import migrations from './migrations/migrations';
import * as schema from './schema';
import { useSession } from '@/state/session';
import { log } from '@/lib/log';
import { optimizeDb } from './optimize';
import { registerTxControl } from './atomic';

/**
 * One repository implementation serves both platforms: every query is awaited. Native runs the synchronous
 * expo-sqlite driver (awaiting its results is a no-op), web runs sql.js behind drizzle's proxy driver
 * (src/data/db.web.ts), which is genuinely async. Hence the async-flavoured type here.
 */
export type Db = BaseSQLiteDatabase<'async', unknown, typeof schema>;
export type DbName = 'kompas.db' | 'kompas-demo.db';
const open = new Map<DbName, ExpoSQLiteDatabase<typeof schema>>();
const raw = new Map<DbName, SQLiteDatabase>();

function nativeDb(name: DbName): ExpoSQLiteDatabase<typeof schema> {
  let db = open.get(name);
  if (!db) {
    const client = openDatabaseSync(name, { enableChangeListener: true });
    raw.set(name, client);
    db = drizzle(client, { schema });
    // execAsync is not prepared, so it accepts transaction control (see atomic.ts).
    registerTxControl(db, { begin: () => client.execAsync('BEGIN'), commit: () => client.execAsync('COMMIT'), rollback: () => client.execAsync('ROLLBACK') });
    open.set(name, db);
  }
  return db;
}

export function openDb(name: DbName): Db {
  return nativeDb(name) as unknown as Db;
}

// Backups (src/integrations/backup): the whole database as bytes — sqlite3_serialize reads through the pager, so
// rows still in the WAL are included without a checkpoint — and a restore that copies a backup's bytes into
// the open connection with SQLite's online backup API, so no file is swapped under a live handle.
export async function serializeDb(name: DbName): Promise<Uint8Array> {
  nativeDb(name);
  return raw.get(name)!.serializeAsync();
}
/** Runs `sql` on an in-memory copy of a serialized database and returns the copy's bytes. */
export async function scrubSerialized(bytes: Uint8Array, sql: string[]): Promise<Uint8Array> {
  const copy = await deserializeDatabaseAsync(bytes);
  try {
    await copy.execAsync(sql.join(';\n'));
    return await copy.serializeAsync();
  } finally {
    await copy.closeAsync();
  }
}
export async function replaceDb(name: DbName, bytes: Uint8Array): Promise<void> {
  nativeDb(name);
  const source = await deserializeDatabaseAsync(bytes);
  try {
    await backupDatabaseAsync({ sourceDatabase: source, destDatabase: raw.get(name)! });
  } finally {
    await source.closeAsync();
  }
}

export function dbNameFor(demo: boolean): DbName {
  return demo ? 'kompas-demo.db' : 'kompas.db';
}

export function getDb(): Db {
  return openDb(dbNameFor(useSession.getState().demo));
}

const OPTIMIZE_DELAY_MS = 3000;

// One migration run per database file, kept so a second switch back is instant.
const migrated = new Map<DbName, Promise<unknown>>();
function migrateOnce(name: DbName): Promise<unknown> {
  let run = migrated.get(name);
  if (!run) {
    log.info('migrate', `${name} starting (${Object.keys(migrations.migrations ?? {}).length} files, journal ${(migrations.journal?.entries ?? []).length} entries)`);
    run = migrate(nativeDb(name), migrations).then(
      () => {
        log.info('migrate', `${name} ok`);
        // Performance A: the planner's statistics, once the first screen is up (never on the start path).
        setTimeout(() => { void optimizeDb(openDb(name)); }, OPTIMIZE_DELAY_MS);
      },
      (e) => {
        // Surface the driver's own message: drizzle wraps it and the wrapper says nothing useful.
        const cause = e instanceof Error && e.cause ? ` — ${String((e.cause as Error).message ?? e.cause)}` : '';
        log.error('migrate', `${name} failed: ${String(e)}${cause}`);
        migrated.delete(name); // a failed run must not latch; let the next mount retry
        throw e;
      },
    );
    migrated.set(name, run);
  }
  return run;
}

/** Phase 9: a run without the UI (the background task) migrates before it reads, as DbGate does. */
export const ensureMigrated = (name: DbName): Promise<unknown> => migrateOnce(name);

/**
 * Mirrors the web hook (src/data/db.web.ts): readiness is tracked per database FILE, not once per
 * mount. drizzle's own `useMigrations` runs its effect with an empty dependency array, so it captures
 * the database from the first render and never migrates another one — while still reporting
 * `success: true` from the first. Switching into demo mode swaps kompas.db for kompas-demo.db, so the
 * app read "ready" against a database with no tables and seeding died on `DELETE FROM "settings"`.
 * Web never showed this because it already keyed readiness by name.
 */
const done = new Set<DbName>();
const failed = new Map<DbName, Error>();

export function useDbReady() {
  const demo = useSession((s) => s.demo);
  const name = dbNameFor(demo);
  const [, bump] = useState(0);
  useEffect(() => {
    let cancelled = false;
    migrateOnce(name).then(
      () => { done.add(name); if (!cancelled) bump((n) => n + 1); },
      (e: unknown) => { failed.set(name, e as Error); if (!cancelled) bump((n) => n + 1); },
    );
    return () => { cancelled = true; };
  }, [name]);
  // Derived during render, NOT held in state: `demo` flips one render before this hook's effect runs,
  // so a state-held `ready` stays true from the previous database for that render — and the consumer's
  // own effect (app/_layout.tsx seeds on [demo, ready]) fires in that window, against a getDb() that
  // already points at the new, unmigrated file. That is what "no such table: settings" was: the seed
  // ran before the migration, not after it. Keying off the name makes the stale render impossible.
  return { ready: done.has(name), error: done.has(name) ? undefined : failed.get(name) };
}
