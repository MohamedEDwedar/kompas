import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { schema } from '../schema';
import type { Db } from '../db';
import migrations from '../migrations/migrations';
import testRules from './fixtures/merchant-rules.fixture.json';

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

/**
 * Tests only: known merchant rules (Albert Heijn, Shell → Brandstof, Ziggo…) for tests written against named
 * merchants. The app ships none (stores spec §2.1); run after seedTaxonomy.
 */
export async function seedTestRules(db: Db): Promise<number> {
  const cats = new Map((await db.select({ id: schema.categories.id, key: schema.categories.key }).from(schema.categories)).map((c) => [c.key, c.id]));
  const subs = await db.select({ id: schema.subcategories.id, c: schema.subcategories.categoryId, n: schema.subcategories.name }).from(schema.subcategories);
  const now = '2026-01-01T00:00:00.000Z';
  const rows = testRules.flatMap((r: { merchantKey: string; displayName: string; categoryKey: string; subcategory?: string }) => {
    const categoryId = cats.get(r.categoryKey);
    if (categoryId == null) return [];
    const subcategoryId = r.subcategory ? subs.find((s) => s.c === categoryId && s.n === r.subcategory)?.id ?? null : null;
    return [{ merchantKey: r.merchantKey, displayName: r.displayName, categoryId, subcategoryId, confidence: 1, source: 'seed' as const, createdAt: now, updatedAt: now }];
  });
  for (let i = 0; i < rows.length; i += 25) await db.insert(schema.merchantRules).values(rows.slice(i, i + 25)).onConflictDoNothing();
  return rows.length;
}
