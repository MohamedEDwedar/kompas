import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { schema } from '../schema';
import type { Db } from '../db';
import migrations from '../migrations/migrations';

const bundle = migrations.migrations as Record<string, string>;
const statements = (idx: number): string[] => bundle[`m${String(idx).padStart(4, '0')}`].split('--> statement-breakpoint');

/**
 * A database migrated up to and including migration `idx`. A data migration's test seeds the old shape with raw SQL on the database
 * at `idx - 1`, then calls `applyMigration(raw, idx)` and asserts the result.
 */
export function dbAt(idx: number): { raw: Database.Database; db: Db } {
  const raw = new Database(':memory:');
  raw.pragma('foreign_keys = ON');
  for (const e of migrations.journal.entries) if (e.idx <= idx) for (const s of statements(e.idx)) raw.exec(s);
  return { raw, db: drizzle(raw, { schema }) as unknown as Db };
}

export function applyMigration(raw: Database.Database, idx: number): void {
  for (const s of statements(idx)) raw.exec(s);
}

/** `idx` and every migration after it: for a test that then reads the database with today's repos, whose schema has the newest columns. */
export function applyFrom(raw: Database.Database, idx: number): void {
  for (const e of migrations.journal.entries) if (e.idx >= idx) applyMigration(raw, e.idx);
}
