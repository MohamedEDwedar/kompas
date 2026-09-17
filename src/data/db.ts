import { drizzle, type ExpoSQLiteDatabase } from 'drizzle-orm/expo-sqlite';
import { useMigrations } from 'drizzle-orm/expo-sqlite/migrator';
import { openDatabaseSync } from 'expo-sqlite';
import migrations from './migrations/migrations';
import * as schema from './schema';
import { useSession } from '@/state/session';

export type Db = ExpoSQLiteDatabase<typeof schema>;
export type DbName = 'kompas.db' | 'kompas-demo.db';
const open = new Map<DbName, Db>();

export function openDb(name: DbName): Db {
  let db = open.get(name);
  if (!db) {
    db = drizzle(openDatabaseSync(name, { enableChangeListener: true }), { schema });
    open.set(name, db);
  }
  return db;
}

export function dbNameFor(demo: boolean): DbName {
  return demo ? 'kompas-demo.db' : 'kompas.db';
}

export function getDb(): Db {
  return openDb(dbNameFor(useSession.getState().demo));
}

export function useDbReady() {
  const demo = useSession((s) => s.demo);
  const { success, error } = useMigrations(openDb(dbNameFor(demo)), migrations);
  return { ready: success, error: error ?? undefined };
}
