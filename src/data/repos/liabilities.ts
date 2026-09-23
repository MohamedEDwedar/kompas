import { eq, isNull } from 'drizzle-orm';
import type { Db } from '../db';
import { liabilities, transactions } from '../schema';

export interface LiabilityRow {
  id: number;
  label: string;
  openingBalanceCents: number;
  currentBalanceCents: number;
  instalmentCents: number | null;
  dueDay: number | null;
}

export async function listLiabilities(db: Db): Promise<LiabilityRow[]> {
  const rows = await db.select().from(liabilities).where(eq(liabilities.active, 1));
  return rows.map((l) => ({ id: l.id, label: l.label, openingBalanceCents: l.openingBalanceCents, currentBalanceCents: l.currentBalanceCents, instalmentCents: l.instalmentCents, dueDay: l.dueDay }));
}

export interface LiabilityPurchaseRow {
  name: string;
  amountCents: number;
  date: string;
}

/**
 * A pending purchase seen in e-mail/manual before it has a category (fixture.ts: "Phase 6c moves it" to
 * its own `purchases` table) — Klarna/bol.com-style rows on PlanLiabilities' "Aankopen" list.
 */
export async function listLiabilityPurchases(db: Db): Promise<LiabilityPurchaseRow[]> {
  const rows = await db
    .select({ name: transactions.displayName, descriptionRaw: transactions.descriptionRaw, amountCents: transactions.amountCents, date: transactions.bookingDate, source: transactions.source })
    .from(transactions)
    .where(isNull(transactions.categoryId));
  return rows.filter((r) => r.source === 'manual').map((r) => ({ name: r.name ?? r.descriptionRaw, amountCents: -r.amountCents, date: r.date }));
}
