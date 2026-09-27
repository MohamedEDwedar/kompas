import { and, gte, lte, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { receipts } from '../schema';
import type { Cycle } from '@/engine/cycle';
import type { LeakInput } from '@/engine/leaks';
import { demoAnalytics } from '../demo/analytics';
import { RECEIPT_COUNT } from '../demo/insights';

// ponytail: the spend-tree (subcategory/product) tables of kompas-phone-spec.md §26 don't exist before
// Phase 4 — in demo mode every function here returns a slice of the demo analytics module regardless of
// its `db`/cycle arguments. Outside demo (ruling W4, final review I2) it returns EMPTY_ANALYTICS' zero/
// empty slice instead: a real install has no analytics yet and must never see the demo figures as its
// own. The prototype has no Insights empty state, so the screens render these empty models as they are.
// Phase 4 replaces each body with a real query over the new tables and keeps this signature.

export const EMPTY_ANALYTICS: typeof demoAnalytics = {
  donut: [],
  groceries12: [],
  snacks: { cents: 0, stores: [] },
  groceriesMax: 0,
  stores: [],
  subcats: [],
  withoutReceipt: { cents: 0, pct: 0 },
  subcategoryExtras: {},
  products: [],
  product: { name: '', sub: '', cents: 0, delta: '', series: [], kiloprijsNuCents: 0, pattern: [], stores: [] },
  moversUp: [],
  moversDown: [],
  prev: {},
  variableHeadlineCents: 0,
  variablePrevHeadlineCents: 0,
  leaks: [],
  // A palette, not user data — kept so a real leak list (Phase 3) still gets colours.
  leaksColors: demoAnalytics.leaksColors,
  health: [],
  basket: [],
  online: { cents: 0, pct: 0, breakdown: '' },
  fixedSeries: [],
  productSeries: [],
  // Outside demo Today's DayBars come from the cycle's transactions (engine/daily.ts); there is no
  // balance history or per-cycle variable history yet, so the sparkline and Trend card stay hidden.
  daily: [],
  balance7: [],
  variable12: [],
  variableMedian: 0,
  variableMax: 0,
};

export function analyticsFor(demo: boolean): typeof demoAnalytics {
  return demo ? demoAnalytics : EMPTY_ANALYTICS;
}

export async function getGroceriesTree(_db: Db, _cycle: Cycle, demo: boolean): Promise<typeof demoAnalytics.subcats> {
  return analyticsFor(demo).subcats;
}

export async function getProducts(_db: Db, _sub: string, demo: boolean): Promise<typeof demoAnalytics.products> {
  return analyticsFor(demo).products;
}

export async function getProduct(_db: Db, _sub: string, _productName: string, demo: boolean): Promise<typeof demoAnalytics.product> {
  return analyticsFor(demo).product;
}

export async function getMovers(_db: Db, _cycle: Cycle, demo: boolean): Promise<{ up: typeof demoAnalytics.moversUp; down: typeof demoAnalytics.moversDown }> {
  const a = analyticsFor(demo);
  return { up: a.moversUp, down: a.moversDown };
}

export async function getComparison(_db: Db, _cycle: Cycle, _mode: 'previous' | 'year' | 'median', demo: boolean): Promise<Record<string, number>> {
  return analyticsFor(demo).prev;
}

export async function getLeaks(_db: Db, _cycle: Cycle, demo: boolean): Promise<LeakInput[]> {
  return analyticsFor(demo).leaks;
}

export async function getHealthSeries(_db: Db, demo: boolean): Promise<typeof demoAnalytics.health> {
  return analyticsFor(demo).health;
}

export async function getDonut(_db: Db, _cycle: Cycle, demo: boolean): Promise<typeof demoAnalytics.donut> {
  return analyticsFor(demo).donut;
}

export async function getCategorySeries(_db: Db, key: string, demo: boolean): Promise<number[]> {
  const a = analyticsFor(demo);
  return key === 'boodschappen' ? a.groceries12 : a.fixedSeries;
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
