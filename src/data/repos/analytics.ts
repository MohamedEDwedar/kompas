import { and, gte, lte, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { receipts } from '../schema';
import type { Cycle } from '@/engine/cycle';
import type { LeakInput } from '@/engine/leaks';
import { demoAnalytics } from '../demo/analytics';
import { RECEIPT_COUNT } from '../demo/insights';

// ponytail: the spend-tree (subcategory/product) tables of kompas-phone-spec.md §26 don't exist before
// Phase 4 — every function here returns a slice of the demo analytics module regardless of its `db`/cycle
// arguments. Phase 4 replaces each body with a real query over the new tables and keeps this signature.

export async function getGroceriesTree(_db: Db, _cycle: Cycle): Promise<typeof demoAnalytics.subcats> {
  return demoAnalytics.subcats;
}

export async function getProducts(_db: Db, _sub: string): Promise<typeof demoAnalytics.products> {
  return demoAnalytics.products;
}

export async function getProduct(_db: Db, _sub: string, _productName: string): Promise<typeof demoAnalytics.product> {
  return demoAnalytics.product;
}

export async function getMovers(_db: Db, _cycle: Cycle): Promise<{ up: typeof demoAnalytics.moversUp; down: typeof demoAnalytics.moversDown }> {
  return { up: demoAnalytics.moversUp, down: demoAnalytics.moversDown };
}

export async function getComparison(_db: Db, _cycle: Cycle, _mode: 'previous' | 'year' | 'median'): Promise<Record<string, number>> {
  return demoAnalytics.prev;
}

export async function getLeaks(_db: Db, _cycle: Cycle): Promise<LeakInput[]> {
  return demoAnalytics.leaks;
}

export async function getHealthSeries(_db: Db): Promise<typeof demoAnalytics.health> {
  return demoAnalytics.health;
}

export async function getDonut(_db: Db, _cycle: Cycle): Promise<typeof demoAnalytics.donut> {
  return demoAnalytics.donut;
}

export async function getCategorySeries(_db: Db, key: string): Promise<number[]> {
  return key === 'boodschappen' ? demoAnalytics.groceries12 : demoAnalytics.fixedSeries;
}

// InsightsCategory's donut center ("7 bonnen") — task-5-fix1.md ruling R5. Demo mode reproduces the
// prototype's own literal; non-demo mode counts real receipts booked within the cycle (no per-category
// link on `receipts` yet, so this isn't scoped to groceries specifically, same ponytail as the rest of
// this file's Phase-4 placeholders).
export async function getReceiptCount(db: Db, cycle: Cycle, demo: boolean): Promise<number> {
  if (demo) return RECEIPT_COUNT;
  // purchasedAt is a full timestamp (fixture.ts: "2026-09-12T17:41:00.000Z"); compare only its date part
  // against the cycle's date-only bounds — a plain lte would wrongly exclude the cycle's own end day.
  const purchasedDate = sql<string>`substr(${receipts.purchasedAt}, 1, 10)`;
  const [row] = await db
    .select({ n: sql<number>`count(*)`.mapWith(Number) })
    .from(receipts)
    .where(and(gte(purchasedDate, cycle.start), lte(purchasedDate, cycle.end)));
  return row?.n ?? 0;
}
