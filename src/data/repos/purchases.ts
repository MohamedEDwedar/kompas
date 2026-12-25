import { payeeLabel } from '@/sharing/adapters/split';
import { BANK_ROW } from '@/sharing/scope';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { purchases, receipts, transactions } from '../schema';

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

/** The purchase a receipt is shared through, if there is one: that of the debit it is linked to, else its own. */
export async function getPurchaseByReceipt(db: Db, receiptId: number): Promise<{ id: number } | null> {
  const [r] = await db.select({ tx: receipts.transactionId }).from(receipts).where(eq(receipts.id, receiptId));
  if (!r) return null;
  const debit = r.tx == null ? null : await getPurchaseByTransaction(db, r.tx);
  if (debit) return debit;
  const [p] = await db.select({ id: purchases.id }).from(purchases).where(and(ownPurchases, eq(purchases.receiptId, receiptId))).orderBy(asc(purchases.id)).limit(1);
  return p ?? null;
}

/**
 * After "Reset transactions" and an import the rows are back under new ids. A shared purchase of mine that lost its bank row takes it again: the
 * same amount, day and merchant key. Payments that are equal in all three are paired in the order they were made: which of them is which changes no
 * cent (the debt is in the split), and one left without its row would be shared a second time. A row that another purchase holds, by itself or through
 * its receipt, is never taken,
 * and a purchase of a receipt has its row through that receipt. Returns how many were linked. One statement when nothing is.
 */
export async function relinkSharedPurchases(db: Db): Promise<number> {
  const fits = (await db.values<[number, number]>(sql`
    select p.id, t.id from share_splits s join purchases p on p.id = s.attached_id join transactions t on t.merchant_key = p.merchant_key and t.booking_date = substr(p.purchased_at, 1, 10) and t.amount_cents = -p.total_cents
    where s.kind = 'purchase' and p.origin = 'own' and p.receipt_id is null and p.merchant_key <> '' and not exists (select 1 from transactions x where x.id = p.transaction_id)
      and t.id not in (select ${BANK_ROW} from purchases p where p.origin = 'own' and ${BANK_ROW} is not null)
    order by p.id, t.id`)) as unknown as [number, number][];
  const linked = new Set<number>(), taken = new Set<number>();
  for (const [p, t] of fits) {
    if (linked.has(p) || taken.has(t)) continue;
    await db.update(purchases).set({ transactionId: t }).where(eq(purchases.id, p));
    linked.add(p); taken.add(t);
  }
  return linked.size;
}

/** The newest purchases a member shared for one shop (matched by its name), one statement: id, day and amount only. */
export async function memberPurchasesAt(db: Db, merchant: string, limit = 50): Promise<{ id: number; purchasedAt: string; totalCents: number }[]> {
  return db.select({ id: purchases.id, purchasedAt: purchases.purchasedAt, totalCents: purchases.totalCents }).from(purchases)
    .where(and(eq(purchases.origin, 'member'), sql`lower(${purchases.merchant}) = lower(${merchant})`)).orderBy(sql`${purchases.purchasedAt} desc`, sql`${purchases.id} desc`).limit(limit);
}
