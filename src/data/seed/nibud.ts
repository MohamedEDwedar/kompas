import { and, eq } from 'drizzle-orm';
import type { Db } from '../db';
import { categories, referenceBudgets } from '../schema';
import NIBUD from '../../../config/nibud.json';

// F17: Nibud reference amounts per household type (config/nibud.json). Unknown amounts are null and are
// never seeded — the Budgets screen then shows "—" rather than a made-up reference.
export type HouseholdType = keyof typeof NIBUD.households;
interface NibudConfig { validYear: number; source: string; households: Record<string, Record<string, number | null>> }

export function referenceRows(config: NibudConfig, household: string, keyToId: Record<string, number>): { categoryId: number; monthlyCents: number }[] {
  const h = config.households[household] ?? {};
  return Object.entries(h).flatMap(([key, cents]) => (cents != null && keyToId[key] != null ? [{ categoryId: keyToId[key], monthlyCents: cents }] : []));
}

// Idempotent on (household, category, year).
export async function seedReferenceBudgets(db: Db, household: HouseholdType): Promise<{ inserted: number; updated: number }> {
  const cfg = NIBUD as NibudConfig;
  const keyToId = Object.fromEntries((await db.select({ id: categories.id, key: categories.key }).from(categories)).map((c) => [c.key, c.id]));
  // Performance A: every sync runs this; the household's rows for the year are read once and a row is written only
  // when it is missing or its amount or source changed (it was a select and an update per row, every sync).
  const have = new Map((await db.select({ id: referenceBudgets.id, categoryId: referenceBudgets.categoryId, monthlyCents: referenceBudgets.monthlyCents, source: referenceBudgets.source })
    .from(referenceBudgets).where(and(eq(referenceBudgets.householdType, household), eq(referenceBudgets.validYear, cfg.validYear)))).map((r) => [r.categoryId, r]));
  let inserted = 0;
  let updated = 0;
  for (const r of referenceRows(cfg, household, keyToId)) {
    const row = have.get(r.categoryId);
    if (row) {
      if (row.monthlyCents !== r.monthlyCents || row.source !== cfg.source) await db.update(referenceBudgets).set({ monthlyCents: r.monthlyCents, source: cfg.source }).where(eq(referenceBudgets.id, row.id));
      updated++;
    } else {
      await db.insert(referenceBudgets).values({ householdType: household, categoryId: r.categoryId, monthlyCents: r.monthlyCents, source: cfg.source, validYear: cfg.validYear });
      inserted++;
    }
  }
  return { inserted, updated };
}
