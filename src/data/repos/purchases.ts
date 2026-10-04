import { payeeLabel } from '@/sharing/adapters/split';
import { and, asc, count, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { categoryIdByKey } from './categories';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { accounts, categories, liabilityPurchases, merchantRules, purchaseItems, purchases, receipts, transactions, wishlist } from '../schema';
import { recordVariant } from './stores';
import { recordLocalChange } from '@/sharing/record';

/** A received purchase (origin 'member') is never ours: every read that feeds money, matching or store totals filters on this. */
export const ownPurchases = eq(purchases.origin, 'own');

// Phase 6c Task 1 (phone spec §25.5, §11.2): a purchase an e-mail (or a store, or the owner) announced before
// the bank posts it. The owner sees it as the pending row the app already knows — a manual transaction without
// a bank row (useTransactions' isPendingPurchase) — linked here by transaction_id; the bank debit merges into it.
export type PurchaseStatus = 'pending' | 'matched' | 'refunded' | 'needs_review' | 'dismissed';
export interface PurchaseItem { name: string; qty: number; lineTotalCents: number }
export interface PurchaseRow {
  id: number;
  source: 'mail' | 'manual' | 'store';
  merchant: string;
  merchantKey: string;
  orderId: string | null;
  purchasedAt: string;
  totalCents: number;
  paymentMethod: string;
  categoryId: number | null;
  status: PurchaseStatus;
  transactionId: number | null;
  receiptId: number | null;
  liabilityId: number | null;
  messageRef: string | null;
  rawJson: string | null;
  dedupeHash: string | null;
  refundedAt: string | null;
  items: PurchaseItem[];
}
export type PurchaseInput = Omit<PurchaseRow, 'id' | 'status' | 'transactionId' | 'receiptId' | 'liabilityId' | 'refundedAt'> & { status?: PurchaseStatus; liabilityId?: number | null };

/** Idempotent on dedupeHash: the same order read twice is one purchase. */
export async function insertPurchase(db: Db, p: PurchaseInput, now: Date): Promise<number> {
  if (p.dedupeHash) {
    const [known] = await db.select({ id: purchases.id }).from(purchases).where(eq(purchases.dedupeHash, p.dedupeHash));
    if (known) return known.id;
  }
  // One order announced twice (confirmation + payment mail, with differing dates) is one purchase.
  if (p.source === 'mail' && p.orderId) {
    const [same] = await db.select({ id: purchases.id }).from(purchases).where(and(ownPurchases, eq(purchases.merchantKey, p.merchantKey), eq(purchases.orderId, p.orderId))).limit(1);
    if (same) return same.id;
  }
  const [row] = await db.insert(purchases).values({
    source: p.source, merchant: p.merchant, merchantKey: p.merchantKey, orderId: p.orderId, purchasedAt: p.purchasedAt, totalCents: p.totalCents,
    paymentMethod: p.paymentMethod, categoryId: p.categoryId, status: p.status ?? 'pending', liabilityId: p.liabilityId ?? null,
    messageRef: p.messageRef, rawJson: p.rawJson, dedupeHash: p.dedupeHash, createdAt: now.toISOString(),
  }).returning({ id: purchases.id });
  // Winkels (stores spec §2.1): the shop's spelling from an e-mail (`mail`) or a store (`app`); the owner's own
  // entry is not a spelling seen anywhere.
  if (p.source !== 'manual') await recordVariant(db, p.merchantKey, p.merchant, p.source === 'mail' ? 'mail' : 'app', p.purchasedAt.slice(0, 10));
  if (p.items.length) await db.insert(purchaseItems).values(p.items.map((i) => ({ purchaseId: row.id, name: i.name, qty: i.qty, lineTotalCents: i.lineTotalCents })));
  // The pending row on the timeline (needs an account to hang on; without one the purchase still counts).
  const [account] = await db.select({ id: accounts.id }).from(accounts).limit(1);
  if (account && (p.status ?? 'pending') === 'pending') {
    const [tx] = await db.insert(transactions).values({
      accountId: account.id, bookingDate: p.purchasedAt, valueDate: p.purchasedAt, amountCents: -p.totalCents, currency: 'EUR',
      descriptionRaw: `${p.merchant}${p.orderId ? ` · ${p.orderId}` : ''}`, merchantKey: p.merchantKey, displayName: p.merchant, categoryId: null,
      source: 'manual', externalRef: p.messageRef ? `mail:${p.messageRef}` : null, dedupeHash: `purchase:${row.id}`, needsReview: 0, createdAt: now.toISOString(),
    }).returning({ id: transactions.id });
    await db.update(purchases).set({ transactionId: tx.id }).where(eq(purchases.id, row.id));
  }
  await recordLocalChange(db, 'purchase', row.id, 'created', now); // after the lines; the adapter shares facts only, never ids or mail
  return row.id;
}

const itemsOf = async (db: Db, id: number) => (await db.select().from(purchaseItems).where(eq(purchaseItems.purchaseId, id)).orderBy(asc(purchaseItems.id))).map((i) => ({ name: i.name, qty: i.qty, lineTotalCents: i.lineTotalCents }));
const toRow = async (db: Db, r: typeof purchases.$inferSelect): Promise<PurchaseRow> => ({
  id: r.id, source: r.source, merchant: r.merchant, merchantKey: r.merchantKey, orderId: r.orderId, purchasedAt: r.purchasedAt, totalCents: r.totalCents,
  paymentMethod: r.paymentMethod, categoryId: r.categoryId, status: r.status, transactionId: r.transactionId, receiptId: r.receiptId, liabilityId: r.liabilityId,
  messageRef: r.messageRef, rawJson: r.rawJson, dedupeHash: r.dedupeHash, refundedAt: r.refundedAt, items: await itemsOf(db, r.id),
});

/** By id, or by dedupe hash (the route /purchases/<hash>). */
export async function getPurchase(db: Db, idOrHash: number | string): Promise<PurchaseRow | null> {
  const [r] = await db.select().from(purchases).where(typeof idOrHash === 'number' ? eq(purchases.id, idOrHash) : eq(purchases.dedupeHash, idOrHash));
  return r ? toRow(db, r) : null;
}

export async function setPurchaseStatus(db: Db, id: number, status: PurchaseStatus, patch: Partial<Pick<PurchaseRow, 'transactionId' | 'receiptId' | 'liabilityId'>> = {}): Promise<void> {
  await db.update(purchases).set({ status, ...patch }).where(eq(purchases.id, id));
}

/** §11.2: announced purchases count as spent until the bank posts them. */
// Test seam (no production caller): the tests read the pending total through it.
export async function pendingPurchaseCents(db: Db, cycleStart: string, cycleEnd: string): Promise<number> {
  const [r] = await db.select({ v: sql<number>`coalesce(sum(${purchases.totalCents}), 0)`.mapWith(Number) }).from(purchases)
    .where(and(ownPurchases, eq(purchases.status, 'pending'), gte(purchases.purchasedAt, cycleStart), lte(purchases.purchasedAt, cycleEnd)));
  return r?.v ?? 0;
}

/**
 * Splitting a card payment with the household needs a purchase to hang the split on. The purchase behind the bank debit is used; without one an
 * own, non-private, `matched` manual purchase is made, linked to the debit (day, total and merchant from the bank row, no items). It adds nothing to
 * any total: spending reads the bank row, pending sums read `pending` purchases, and the store ledger merges a purchase into the row it points at.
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

/** The purchase behind a timeline row (its placeholder, or the bank row it merged into). */
export async function getPurchaseByTransaction(db: Db, transactionId: number): Promise<PurchaseRow | null> {
  const [r] = await db.select().from(purchases).where(and(ownPurchases, eq(purchases.transactionId, transactionId)));
  return r ? toRow(db, r) : null;
}

/**
 * "Betaald met cadeaukaart of contant": no bank row will come. The placeholder becomes an ordinary expense in the
 * purchase's category (else the shop's rule, else Overig), so it keeps counting — as spent, no longer pending.
 */
export async function settlePurchaseOffBank(db: Db, id: number): Promise<void> {
  const p = await getPurchase(db, id);
  if (!p) return;
  const [rule] = await db.select({ categoryId: merchantRules.categoryId }).from(merchantRules).where(eq(merchantRules.merchantKey, p.merchantKey));
  const categoryId = p.categoryId ?? rule?.categoryId ?? (await categoryIdByKey(db, CATEGORY_KEY.other));
  if (p.transactionId != null && categoryId != null) await db.update(transactions).set({ categoryId, categorySource: 'manual' }).where(eq(transactions.id, p.transactionId));
  await setPurchaseStatus(db, id, 'matched');
}

/** "Negeer deze aankoop": it never counts, and its placeholder leaves the timeline. */
export async function dismissPurchase(db: Db, id: number): Promise<void> {
  const p = await getPurchase(db, id);
  if (!p) return;
  const [row] = p.transactionId != null ? await db.select({ source: transactions.source }).from(transactions).where(eq(transactions.id, p.transactionId)) : [];
  if (row?.source === 'manual') await removePlaceholder(db, p.transactionId!, null);
  await recordLocalChange(db, 'purchase', id, 'deleted', new Date()); // before the status change, so privacy is still readable
  await setPurchaseStatus(db, id, 'dismissed', { transactionId: null });
}

/**
 * Removes a purchase's placeholder row. What points at it (a scanned receipt, a bought wish, a BNPL purchase)
 * moves to the bank row that replaces it, or lets go when nothing does.
 */
export async function removePlaceholder(db: Db, placeholderId: number, replacementId: number | null): Promise<void> {
  // The link is two-way (receipts.transaction_id and transactions.receipt_id): the bank row gets the receipt too, or a
  // second receipt of equal amount and day could claim it.
  if (replacementId != null) {
    const [rc] = await db.select({ id: receipts.id }).from(receipts).where(eq(receipts.transactionId, placeholderId)).orderBy(asc(receipts.id)).limit(1);
    if (rc) await db.update(transactions).set({ receiptId: rc.id }).where(and(eq(transactions.id, replacementId), isNull(transactions.receiptId)));
  }
  await db.update(receipts).set({ transactionId: replacementId }).where(eq(receipts.transactionId, placeholderId));
  await db.update(wishlist).set({ transactionId: replacementId }).where(eq(wishlist.transactionId, placeholderId));
  await db.update(liabilityPurchases).set({ transactionId: replacementId }).where(eq(liabilityPurchases.transactionId, placeholderId));
  await db.delete(transactions).where(eq(transactions.id, placeholderId));
}

/** The newest purchases a member shared for one shop (matched by its name), one statement: id, day and amount only. */
export async function memberPurchasesAt(db: Db, merchant: string, limit = 50): Promise<{ id: number; purchasedAt: string; totalCents: number }[]> {
  return db.select({ id: purchases.id, purchasedAt: purchases.purchasedAt, totalCents: purchases.totalCents }).from(purchases)
    .where(and(eq(purchases.origin, 'member'), sql`lower(${purchases.merchant}) = lower(${merchant})`)).orderBy(sql`${purchases.purchasedAt} desc`, sql`${purchases.id} desc`).limit(limit);
}

/** The bank transaction each purchase is matched to (null when none yet). */
export async function purchasesByIds(db: Db, ids: number[]): Promise<{ id: number; tx: number | null }[]> {
  if (!ids.length) return [];
  return db.select({ id: purchases.id, tx: purchases.transactionId }).from(purchases).where(inArray(purchases.id, ids));
}

/** Own purchases that came from mail, bought in [start, end]. */
export async function countMailPurchasesBetween(db: Db, start: string, end: string): Promise<number> {
  const [r] = await db.select({ n: count() }).from(purchases).where(and(ownPurchases, eq(purchases.source, 'mail'), gte(purchases.purchasedAt, start), lte(purchases.purchasedAt, end)));
  return r?.n ?? 0;
}
