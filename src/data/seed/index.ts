import { eq } from 'drizzle-orm';
import { schema } from '../schema';
import type { Db } from '../db';
import { SUBCATEGORIES } from './subcategories';
import taxonomy from './taxonomy.json';
import rules from './merchant-rules.json';
import { getClock } from '@/lib/clock';

type Kind = (typeof schema.categories.$inferInsert)['kind'];

// SQLite binds one variable per column; chunk so a batch never approaches the limit.
const CHUNK = 25;
const chunks = <T,>(xs: T[]) => Array.from({ length: Math.ceil(xs.length / CHUNK) }, (_, i) => xs.slice(i * CHUNK, (i + 1) * CHUNK));

// Phone spec §10.4: the category taxonomy and ~100 NL merchant rules. Idempotent — inserts only the keys
// that are missing (and skips a key another start inserted meanwhile), so it runs on every start of a real
// database without touching the owner's edits. No db.transaction: the expo-sqlite driver commits before an
// async callback resolves (src/data/demo/seed.ts), and nothing here needs all-or-nothing.
export async function seedTaxonomyAndRules(db: Db): Promise<{ categories: number; rules: number }> {
  const now = getClock()().toISOString();
  const existing = new Set((await db.select({ key: schema.categories.key }).from(schema.categories)).map((c) => c.key));
  const newCategories = taxonomy.filter((c) => !existing.has(c.key)).map((c) => ({ key: c.key, name: c.name, kind: c.kind as Kind, parentId: null }));
  for (const batch of chunks(newCategories)) await db.insert(schema.categories).values(batch).onConflictDoNothing();

  const byKey = new Map((await db.select({ id: schema.categories.id, key: schema.categories.key }).from(schema.categories)).map((c) => [c.key, c.id]));
  // Phase 4: the §26.1 subcategories (unique on category + name, so a re-run adds nothing).
  const haveSub = new Set((await db.select({ c: schema.subcategories.categoryId, n: schema.subcategories.name }).from(schema.subcategories)).map((r) => `${r.c}:${r.n}`));
  const newSubs = SUBCATEGORIES.flatMap((s) => {
    const categoryId = byKey.get(s.category);
    return categoryId == null || haveSub.has(`${categoryId}:${s.name}`) ? [] : [{ categoryId, name: s.name, discretionary: s.discretionary ? 1 : 0, seeded: 1 }];
  });
  for (const batch of chunks(newSubs)) await db.insert(schema.subcategories).values(batch).onConflictDoNothing();
  // Seed rules may name a subcategory of their own category (§26.2 step 6, e.g. Shell → Brandstof).
  const subId = new Map((await db.select({ id: schema.subcategories.id, c: schema.subcategories.categoryId, n: schema.subcategories.name }).from(schema.subcategories)).map((r) => [`${r.c}:${r.n}`, r.id]));
  const subOf = (r: { subcategory?: string }, categoryId: number) => (r.subcategory ? subId.get(`${categoryId}:${r.subcategory}`) ?? null : null);
  const haveRules = await db.select({ k: schema.merchantRules.merchantKey, source: schema.merchantRules.source, sub: schema.merchantRules.subcategoryId }).from(schema.merchantRules);
  const have = new Set(haveRules.map((r) => r.k));
  const newRules = rules.flatMap((r) => {
    const categoryId = byKey.get(r.categoryKey);
    return have.has(r.merchantKey) || categoryId == null ? [] : [{ merchantKey: r.merchantKey, displayName: r.displayName, categoryId, subcategoryId: subOf(r, categoryId), confidence: 1, source: 'seed' as const, createdAt: now, updatedAt: now }];
  });
  for (const batch of chunks(newRules)) await db.insert(schema.merchantRules).values(batch).onConflictDoNothing();
  // A database seeded before Phase 4: its untouched seed rules learn their subcategory.
  for (const r of rules) {
    const categoryId = byKey.get(r.categoryKey);
    const sub = categoryId == null ? null : subOf(r, categoryId);
    const old = haveRules.find((h) => h.k === r.merchantKey);
    if (sub != null && old && old.source === 'seed' && old.sub == null) await db.update(schema.merchantRules).set({ subcategoryId: sub }).where(eq(schema.merchantRules.merchantKey, r.merchantKey));
  }
  return { categories: newCategories.length, rules: newRules.length };
}
