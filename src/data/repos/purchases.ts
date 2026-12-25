import { NEUTRAL_LABEL, payeeLabel, safeLabel } from '@/sharing/adapters/split';
import { BANK_ROW, SHARED_NOW } from '@/sharing/scope';
import { onJoint } from './jointRows';
import { isBusinessName, isCardPayment, storeKeyForName } from '@/normalise/merchant';
import { and, asc, eq, sql, type SQL } from 'drizzle-orm';
import type { Db } from '../db';
import { purchases, receipts, transactions } from '../schema';
import { isBusinessPayee } from './stores';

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
  const [t] = await db.select({ day: transactions.bookingDate, cents: transactions.amountCents, key: transactions.merchantKey, categoryId: transactions.categoryId }).from(transactions).where(eq(transactions.id, transactionId));
  if (!t || t.cents >= 0) throw new Error('purchase: only a bank debit can be split');
  const [row] = await db.insert(purchases).values({
    source: 'manual', merchant: await paymentLabel(db, transactionId), merchantKey: t.key, purchasedAt: t.day, totalCents: -t.cents, categoryId: t.categoryId, status: 'matched',
    transactionId, dedupeHash: `split-tx:${transactionId}`, createdAt: now.toISOString(),
  }).returning({ id: purchases.id });
  return row.id;
}

/**
 * The purchase behind a bank row (the split anchor), if there is one. A debit can have two: its own, and the one of the receipt linked to it. The
 * one that is shared now comes first, so the same payment is never shared a second time; then one that was, then its own.
 */
export async function getPurchaseByTransaction(db: Db, transactionId: number): Promise<{ id: number } | null> {
  const [r] = (await db.values<[number]>(sql`select p.id from purchases p
    where p.origin = 'own' and (p.transaction_id = ${transactionId} or (p.transaction_id is null and p.receipt_id in (select id from receipts where transaction_id = ${transactionId})))
    order by p.id in (select pid from ${SHARED_NOW}) desc, exists (select 1 from share_splits s where s.kind = 'purchase' and s.attached_id = p.id) desc, p.transaction_id is null, p.id limit 1`)) as unknown as [number][];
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
 * What the household reads for a payment (P-7, E-6): "Payment", unless something says that a shop was paid. That is its receipt, an order (its own row), a
 * payment by card in the bank's own words, a legal form in the name, or a payee the classifier is sure is a business. A bank's text need not say that a
 * payment went to a person, so the doubt is on the side of "Payment".
 */
export async function paymentLabel(db: Db, transactionId: number): Promise<string> {
  type Row = [name: string | null, key: string, description: string, source: string, iban: string | null, shop: string | null];
  const [t] = (await db.values<Row>(sql`select t.display_name, t.merchant_key, t.description_raw, t.source, t.counterparty_iban,
    (select r.merchant from receipts r where r.transaction_id = t.id and trim(r.merchant) <> '' order by r.id limit 1) from transactions t where t.id = ${transactionId}`)) as unknown as Row[];
  if (!t) return NEUTRAL_LABEL;
  const [name, key, description, source, iban, shop] = t;
  if (shop) return safeLabel(shop.trim());
  const isShop = source === 'manual' || (iban == null && isCardPayment(description)) || isBusinessName(name ?? '') || (await isBusinessPayee(db, key));
  return isShop ? payeeLabel(name, key) : NEUTRAL_LABEL;
}

/** What there is to share of a debit: what was paid less the refunds the app knows of. The own row of an order paid later was lowered by them already. */
export async function payableCents(db: Db, transactionId: number): Promise<number> {
  const [r] = (await db.values<[number]>(sql`select -t.amount_cents - case when t.source = 'manual' then 0 else coalesce((select sum(json_extract(a.payload_json, '$.cents')) from receipts r join alerts a
      on a.dedupe_key >= 'refund_received:' || r.id || ':' and a.dedupe_key < 'refund_received:' || r.id || ';' where r.transaction_id = t.id), 0) end
    from transactions t where t.id = ${transactionId}`)) as unknown as [number][];
  return r ? Math.max(0, Number(r[0])) : 0;
}

/**
 * The purchase a receipt is shared through: that of its bank debit, else one of its own that stands for the receipt until the debit comes. It carries no
 * lines (what was bought never goes with a split), and the Receipts switch does not send it (sharing/adapters/purchase.ts). Idempotent.
 */
export async function ensurePurchaseForReceipt(db: Db, receiptId: number, now: Date): Promise<number> {
  const have = await getPurchaseByReceipt(db, receiptId);
  if (have) return have.id;
  const [r] = await db.select({ merchant: receipts.merchant, day: receipts.purchasedAt, cents: receipts.totalCents, tx: receipts.transactionId }).from(receipts).where(eq(receipts.id, receiptId));
  if (!r) throw new Error('purchase: no such receipt');
  if (r.tx != null) return ensurePurchaseForTransaction(db, r.tx, now);
  const [row] = await db.insert(purchases).values({
    source: 'manual', merchant: r.merchant.trim() ? safeLabel(r.merchant.trim()) : NEUTRAL_LABEL, merchantKey: storeKeyForName(r.merchant), purchasedAt: r.day.slice(0, 10), totalCents: r.cents, status: 'matched',
    receiptId, dedupeHash: `split-rc:${receiptId}`, createdAt: now.toISOString(),
  }).returning({ id: purchases.id });
  return row.id;
}

/**
 * Before receipts go (`gone`: a condition on receipts `r`): a purchase that is known by such a receipt alone takes the bank row that receipt is linked to, with
 * what a later "Reset transactions" finds it by (relinkSharedPurchases). The own row of an order paid later goes with its receipt; when the mail is read again
 * the purchase finds the new one the same way. Without a row it keeps nothing here; its split is in the balance as before.
 */
export async function keepBankRow(db: Db, gone: SQL): Promise<void> {
  await db.run(sql`update purchases set (transaction_id, merchant_key, purchased_at, total_cents) = (select t.id, t.merchant_key, t.booking_date, -t.amount_cents from receipts r join transactions t on t.id = r.transaction_id where r.id = purchases.receipt_id)
    where origin = 'own' and transaction_id is null and receipt_id in (select r.id from receipts r join transactions t on t.id = r.transaction_id where t.dedupe_hash <> 'receipt:' || r.id and ${gone})`);
  await db.run(sql`update purchases set transaction_id = null where transaction_id in (select t.id from receipts r join transactions t on t.id = r.transaction_id where t.dedupe_hash = 'receipt:' || r.id and ${gone})`);
  await db.run(sql`update purchases set receipt_id = null where receipt_id in (select r.id from receipts r where ${gone})`);
}

/** Before the own row of a pay-later order goes and its receipt stays: a purchase that is known by the row hangs on the receipt, and so on the debit it gets. */
export const keepReceipt = async (db: Db, transactionId: number, receiptId: number): Promise<unknown> =>
  db.update(purchases).set({ transactionId: null, receiptId }).where(and(ownPurchases, eq(purchases.transactionId, transactionId)));

/**
 * After "Reset transactions" and an import the rows are back under new ids. A shared purchase of mine that lost its bank row takes it again: the
 * same amount, day and merchant key. Payments that are equal in all three are paired in the order they were made: which of them is which changes no
 * cent (the debt is in the split), and one left without its row would be shared a second time. A row that another purchase holds, by itself or through
 * its receipt, is never taken, and a purchase of a receipt has its row through that receipt. Returns how many were linked. One statement when nothing is.
 */
export async function relinkSharedPurchases(db: Db): Promise<number> {
  const fits = (await db.values<[number, number]>(sql`
    select p.id, t.id from share_splits s join purchases p on p.id = s.attached_id join transactions t on t.merchant_key = p.merchant_key and t.booking_date = substr(p.purchased_at, 1, 10) and t.amount_cents = -p.total_cents
    where s.kind = 'purchase' and p.origin = 'own' and p.receipt_id is null and p.merchant_key <> '' and not exists (select 1 from transactions x where x.id = p.transaction_id)
      and t.id not in (select ${BANK_ROW} from purchases p where p.origin = 'own' and ${BANK_ROW} is not null)
    order by p.id, ${onJoint()}, t.id`)) as unknown as [number, number][]; // an equal row on a joint account comes last: what I paid myself is what is shared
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
