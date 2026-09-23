import { and, eq, isNull } from 'drizzle-orm';
import type { Db } from '../db';
import { liabilities, transactions } from '../schema';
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
 * so demo mode returns the literal rows (src/data/demo/liabilities.ts, with their own noteNl/chip second
 * lines no real data backs yet); non-demo mode restores the real signal — unlinked manual transactions
 * (no category, entered by hand rather than from a bank feed) — same as before the R4 fix, with a
 * ponytail note that noteNl/chip have no real source yet either (task-5-fix2.md ruling W4).
 */
export async function listLiabilityPurchases(db: Db, demo: boolean): Promise<LiabilityPurchaseRow[]> {
  if (demo) return LIABILITY_PURCHASES;
  const rows = await db
    .select({ name: transactions.displayName, descriptionRaw: transactions.descriptionRaw, amountCents: transactions.amountCents })
    .from(transactions)
    .where(and(isNull(transactions.categoryId), eq(transactions.source, 'manual')));
  // ponytail: no real note/chip source yet (Phase 6c's purchases table) — a real unlinked purchase shows
  // its amount with an empty second line and no chip rather than an invented one. T9's avatar fields: no
  // initials literal (the hook derives them from the name), the uncategorised 'openstaand' colour like the
  // demo's unmatched Klarna row, and no route until Phase 6c gives purchases their own ids.
  return rows.map((t) => ({ name: t.name ?? t.descriptionRaw, initials: null, categoryKey: 'openstaand', amountCents: -t.amountCents, noteNl: '', chip: null, route: null }));
}
