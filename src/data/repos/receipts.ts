import { and, asc, count, desc, eq, gte, isNull, ne } from 'drizzle-orm';
import type { Db } from '../db';
import { receiptItems, receipts, transactions } from '../schema';

export interface ReceiptDetail {
  id: number;
  merchant: string;
  store: string | null;
  purchasedAt: string;
  totalCents: number;
  items: { name: string; qty: number; kind: string | null; priceCents: number; discount: boolean }[];
  transactionId: number | null;
}

export async function getReceipt(db: Db, id: number): Promise<ReceiptDetail | null> {
  const rows = await db.select().from(receipts).where(eq(receipts.id, id)).limit(1);
  const r = rows[0];
  if (!r) return null;
  const items = await db
    .select()
    .from(receiptItems)
    .where(eq(receiptItems.receiptId, id))
    .orderBy(asc(receiptItems.id));
  return {
    id: r.id,
    merchant: r.merchant,
    store: r.store,
    purchasedAt: r.purchasedAt,
    totalCents: r.totalCents,
    transactionId: r.transactionId,
    items: items.map((i) => ({
      name: i.name,
      qty: i.qty,
      kind: i.itemKind,
      priceCents: i.lineTotalCents,
      discount: i.discountCents > 0,
    })),
  };
}

/** Receipts still needing the owner's attention (not yet `confirmed`) — Today's "te bevestigen" badge. */
export async function countReceiptsToConfirm(db: Db): Promise<number> {
  const [row] = await db.select({ n: count() }).from(receipts).where(ne(receipts.status, 'confirmed'));
  return row?.n ?? 0;
}

/** The newest receipt still to confirm — where Today's receipts chip opens the review (the demo's Lidl
 *  € 34,18, as the prototype's go('scan-review')); null when none. */
export async function firstReceiptToConfirm(db: Db): Promise<number | null> {
  const [row] = await db.select({ id: receipts.id }).from(receipts).where(ne(receipts.status, 'confirmed')).orderBy(desc(receipts.purchasedAt), desc(receipts.id)).limit(1);
  return row?.id ?? null;
}

export interface UnlinkedReceipt { id: number; merchant: string; source: string; purchasedAt: string; totalCents: number; itemCount: number }

/** Receipts with no matching transaction yet (LinkReceipt sheet, Task 9). */
export async function listUnlinkedReceipts(db: Db): Promise<UnlinkedReceipt[]> {
  const rows = await db.select().from(receipts).where(isNull(receipts.transactionId)).orderBy(desc(receipts.purchasedAt));
  return Promise.all(
    rows.map(async (r) => {
      const [c] = await db.select({ n: count() }).from(receiptItems).where(eq(receiptItems.receiptId, r.id));
      return { id: r.id, merchant: r.merchant, source: r.source, purchasedAt: r.purchasedAt, totalCents: r.totalCents, itemCount: c?.n ?? 0 };
    }),
  );
}

/** Receipts of one source purchased on or after `since` (ISO date) — Settings → Bonnen's photo count. */
export async function countReceiptsSince(db: Db, source: 'photo' | 'lidl' | 'ah' | 'jumbo', since: string): Promise<number> {
  const [row] = await db.select({ n: count() }).from(receipts).where(and(eq(receipts.source, source), gte(receipts.purchasedAt, since)));
  return row?.n ?? 0;
}

/** Link a receipt and a bank debit both ways (§9.1). The receipt side is written first: a failure in
 *  between leaves a linked receipt, which the rematch step no longer revisits, never a claimed debit. */
export async function linkReceipt(db: Db, receiptId: number, transactionId: number, confidence: number): Promise<void> {
  await db.update(receipts).set({ transactionId, matchConfidence: confidence }).where(eq(receipts.id, receiptId));
  await db.update(transactions).set({ receiptId }).where(eq(transactions.id, transactionId));
}
