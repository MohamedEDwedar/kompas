import { drizzle, type ExpoSQLiteDatabase } from 'drizzle-orm/expo-sqlite';
import { useMigrations } from 'drizzle-orm/expo-sqlite/migrator';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import { openDatabaseSync } from 'expo-sqlite';
import migrations from './migrations/migrations';
import * as schema from './schema';
import { useSession } from '@/state/session';

/**
 * One repository implementation serves both platforms: every query is awaited. Native runs the synchronous
 * expo-sqlite driver (awaiting its results is a no-op), web runs sql.js behind drizzle's proxy driver
 * (src/data/db.web.ts), which is genuinely async. Hence the async-flavoured type here.
 */
export type Db = BaseSQLiteDatabase<'async', unknown, typeof schema>;
export type DbName = 'kompas.db' | 'kompas-demo.db';
const open = new Map<DbName, ExpoSQLiteDatabase<typeof schema>>();

function nativeDb(name: DbName): ExpoSQLiteDatabase<typeof schema> {
  let db = open.get(name);
  if (!db) {
    db = drizzle(openDatabaseSync(name, { enableChangeListener: true }), { schema });
    open.set(name, db);
  }
  return db;
}

export function openDb(name: DbName): Db {
  return nativeDb(name) as unknown as Db;
}

export function dbNameFor(demo: boolean): DbName {
  return demo ? 'kompas-demo.db' : 'kompas.db';
}

export function getDb(): Db {
  return openDb(dbNameFor(useSession.getState().demo));
}

export function useDbReady() {
  const demo = useSession((s) => s.demo);
  const { success, error } = useMigrations(nativeDb(dbNameFor(demo)), migrations);
  return { ready: success, error: error ?? undefined };
}
