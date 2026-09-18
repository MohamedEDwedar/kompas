import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { schema } from '../schema';
import type { Db } from '../db';
import migrations from '../migrations/migrations';

/*
 * Shared test database: the same migration the app runs, against better-sqlite3 with foreign keys on.
 * expo-sqlite has no Node build, so there is no shim here — tests exercise the real SQL, not a mock.
 */
const MIGRATION: string = migrations.migrations.m0000;

export function makeTestDb() {
  const raw = new Database(':memory:');
  raw.pragma('foreign_keys = ON');
  for (const stmt of MIGRATION.split('--> statement-breakpoint')) raw.exec(stmt);
  return { raw, db: drizzle(raw, { schema }) as unknown as Db };
}
