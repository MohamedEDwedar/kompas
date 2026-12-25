import { payeeLabel } from '@/sharing/adapters/split';
import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { purchases, transactions } from '../schema';

/** A received purchase (origin 'member') is never ours: every read that feeds money, matching or store totals filters on this. */
export const ownPurchases = eq(purchases.origin, 'own');

// An order e-mail is a receipt (Clarity C1). What is left of `purchases`: the anchor a split hangs on (below) and the rows members share.

/**
 * Splitting a card payment with the household needs a purchase to hang the split on. The purchase behind the bank debit is used; without one an
 * own, non-private, `matched` manual purchase is made, linked to the debit (day, total and merchant from the bank row, no items). It adds nothing to
 * any total: spending reads the bank row, and the store ledger merges a purchase into the row it points at.
 * Nothing is recorded for sharing (the split carries the label and amount itself).
 */
export async function ensurePurchaseForTransaction(db: Db, transactionId: number, now: Date): Promise<number> {
  const have = await getPurchaseByTransaction(db, transactionId);
  if (have) return have.id;
  const [t] = await db.select({ day: transactions.bookingDate, cents: transactions.amountCents, name: transactions.displayName, key: transactions.merchantKey, categoryId: transactions.categoryId }).from(transactions).where(eq(transactions.id, transactionId));
  if (!t || t.cents >= 0) throw new Error('purchase: only a bank debit can be split');
  const [row] = await db.insert(purchases).values({
    source: 'manual', merchant: payeeLabel(t.name, t.key), merchantKey: t.key, purchasedAt: t.day, totalCents: -t.cents, categoryId: t.categoryId, status: 'matched',
    transactionId, dedupeHash: `split-tx:${transactionId}`, createdAt: now.toISOString(),
  }).returning({ id: purchases.id });
  return row.id;
}

/**
 * The purchase behind a bank row (the split anchor), if there is one. A debit can have two: its own, and the one of the receipt linked to it. The
 * one that is shared comes first, so the same payment is never shared a second time; then its own.
 */
export async function getPurchaseByTransaction(db: Db, transactionId: number): Promise<{ id: number } | null> {
  const [r] = (await db.values<[number]>(sql`select p.id from purchases p
    where p.origin = 'own' and (p.transaction_id = ${transactionId} or (p.transaction_id is null and p.receipt_id in (select id from receipts where transaction_id = ${transactionId})))
    order by exists (select 1 from share_splits s where s.kind = 'purchase' and s.attached_id = p.id) desc, p.transaction_id is null, p.id limit 1`)) as unknown as [number][];
  return r ? { id: Number(r[0]) } : null;
}

/** The newest purchases a member shared for one shop (matched by its name), one statement: id, day and amount only. */
export async function memberPurchasesAt(db: Db, merchant: string, limit = 50): Promise<{ id: number; purchasedAt: string; totalCents: number }[]> {
  return db.select({ id: purchases.id, purchasedAt: purchases.purchasedAt, totalCents: purchases.totalCents }).from(purchases)
    .where(and(eq(purchases.origin, 'member'), sql`lower(${purchases.merchant}) = lower(${merchant})`)).orderBy(sql`${purchases.purchasedAt} desc`, sql`${purchases.id} desc`).limit(limit);
}
