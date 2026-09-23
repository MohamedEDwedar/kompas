import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { liabilities } from '../schema';
import { LIABILITY_PURCHASES, type LiabilityPurchaseRaw } from '../demo/liabilities';

export interface LiabilityRow {
  id: number;
  label: string;
  // Nullable override for LiabilityCard's avatar (schema.ts's own comment on this column) — a row
  // without one falls back to the general split-on-"·" initials rule.
  initials: string | null;
  openingBalanceCents: number;
  currentBalanceCents: number;
  instalmentCents: number | null;
  dueDay: number | null;
}

export async function listLiabilities(db: Db): Promise<LiabilityRow[]> {
  const rows = await db.select().from(liabilities).where(eq(liabilities.active, 1));
  return rows.map((l) => ({ id: l.id, label: l.label, initials: l.initials, openingBalanceCents: l.openingBalanceCents, currentBalanceCents: l.currentBalanceCents, instalmentCents: l.instalmentCents, dueDay: l.dueDay }));
}

export type LiabilityPurchaseRow = LiabilityPurchaseRaw;

/**
 * PlanLiabilities' "Aankopen" list. No `purchases` table exists yet (fixture.ts: "Phase 6c moves it"),
 * so this returns the literal demo rows (src/data/demo/liabilities.ts) regardless of `db` — ponytail:
 * same pattern as repos/candidates.ts and repos/analytics.ts; Phase 6c replaces this body with a real
 * query and keeps the signature.
 */
export async function listLiabilityPurchases(_db: Db): Promise<LiabilityPurchaseRow[]> {
  return LIABILITY_PURCHASES;
}
