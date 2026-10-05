import { and, asc, eq } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { categories, merchantRules, receiptItems, receipts } from '@/data/schema';
import { storeKeyForName } from '@/normalise/merchant';
import type { Adapter } from './index';
import { applyMemberPurchase, purchaseAdapter } from './purchase';

/**
 * Own mail receipts (an order e-mail is a receipt, C1): store, day, amount, category key and item lines only, as purchases were. Never the
 * order id, mail reference, raw JSON, payment method or bank link. They travel as `purchase` records (wireType), so another phone applies
 * them as it always did; a record naming one of these share ids that comes back is dropped by the one-type-per-share-id guard.
 * Store and scanned receipts are not shared (as before).
 */
export const receiptAdapter: Adapter = {
  type: 'receipt',
  async read(db, id) {
    const [r] = await db.select({ merchant: receipts.merchant, purchasedAt: receipts.purchasedAt, totalCents: receipts.totalCents, currency: receipts.currency }).from(receipts).where(and(eq(receipts.id, id), eq(receipts.source, 'mail')));
    if (!r) return null;
    const [rule] = await db.select({ key: categories.key }).from(merchantRules).innerJoin(categories, eq(categories.id, merchantRules.categoryId)).where(eq(merchantRules.merchantKey, storeKeyForName(r.merchant)));
    const items = (await db.select().from(receiptItems).where(eq(receiptItems.receiptId, id)).orderBy(asc(receiptItems.id))).map((i) => ({ name: i.name, qty: i.qty, lineTotalCents: i.lineTotalCents }));
    return { ...r, purchasedAt: r.purchasedAt.slice(0, 10), categoryKey: rule?.key ?? null, items };
  },
  isPrivate: async (db: Db, id) => ((await db.select({ p: receipts.private }).from(receipts).where(eq(receipts.id, id)))[0]?.p ?? 0) === 1,
  apply: (db, shareId, f, ctx) => applyMemberPurchase(db, shareId, f, ctx),
  remove: (db, localId, ctx) => purchaseAdapter.remove(db, localId, ctx),
  async *snapshot(db) {
    for (const r of await db.select({ id: receipts.id }).from(receipts).where(and(eq(receipts.source, 'mail'), eq(receipts.private, 0)))) yield r.id;
  },
};
