import { and, asc, eq, gte, isNotNull, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { atomic } from '@/data/atomic';
import { alerts, liabilityPurchases, receipts, settings, transactions } from '@/data/schema';
import { afterLiabilityChange } from '@/data/repos/liabilityLedger';
import { dismissedReceiptKey, removeReceiptSpend } from '@/data/repos/receipts';
import { getSetting, setSetting } from '@/data/repos/settings';
import { refundedTable, tableFields } from '@/integrations/liabilities/bnplCommon';
import { storeKeyForName } from '@/normalise/merchant';
import { log } from '@/lib/log';
import { rematchReceipts } from './rematchReceipts';

export const PAY_LATER_MARKER = 'liabilities.payLater.v1';
type Debt = typeof liabilityPurchases.$inferSelect;
const tableCents = (p: Debt) => (p.scheduleJson ? (JSON.parse(p.scheduleJson) as { amountCents: number }[]) : []).reduce((a, i) => a + i.amountCents, 0);

/** What was refunded per receipt, and the day of the last one, from the marks of the refunds (`refund_received:<receipt>:<cents>:<day>`). */
async function refunds(db: Db): Promise<Map<number, { cents: number; day: string }>> {
  const out = new Map<number, { cents: number; day: string }>();
  for (const { key } of await db.select({ key: alerts.dedupeKey }).from(alerts).where(and(gte(alerts.dedupeKey, 'refund_received:'), lt(alerts.dedupeKey, 'refund_received;')))) {
    const [, id, cents, day] = key.split(':');
    const was = out.get(Number(id)) ?? { cents: 0, day: '' };
    out.set(Number(id), { cents: was.cents + Number(cents), day: day > was.day ? day : was.day });
  }
  return out;
}

/**
 * Once, for what earlier versions left (24 Dec 2026): pay-later orders refunded in part whose spend row and instalments kept the full
 * price, debts doubled by a reset and a new connection, bank rows without a name, and orders the matcher no longer looked at. Every debt
 * it touches is in the log, by id only. What the data cannot decide stays as it is. True when something the Plan shows changed.
 */
export async function repairPayLater(db: Db, now: Date): Promise<{ transactions: number; plan: boolean }> {
  const out = { transactions: 0, plan: false };
  if ((await getSetting<string>(db, PAY_LATER_MARKER)) === 'done') return out;
  const refunded = await refunds(db);
  const orders = await db.select({ p: liabilityPurchases, r: receipts, hash: transactions.dedupeHash, spend: transactions.amountCents }).from(receipts)
    .leftJoin(liabilityPurchases, eq(liabilityPurchases.receiptId, receipts.id)).leftJoin(transactions, eq(transactions.id, receipts.transactionId))
    .where(and(eq(receipts.source, 'mail'), isNull(receipts.refundedAt), isNull(receipts.ownerEditedAt), or(isNotNull(liabilityPurchases.id), sql`${transactions.dedupeHash} = 'receipt:' || ${receipts.id}`)));
  for (const { p, r, hash, spend } of orders) {
    const back = refunded.get(r.id);
    if (!back) continue;
    const own = hash === `receipt:${r.id}`;
    // The parts made up the whole price: the debt went, the order did not.
    if (!p) {
      if (!own || back.cents < r.totalCents) continue;
      await atomic(db, async () => {
        await db.update(receipts).set({ refundedAt: back.day }).where(eq(receipts.id, r.id));
        await removeReceiptSpend(db, r.id);
      });
      log.info('repair.payLater order refunded in full', { receipt: r.id });
      out.transactions++;
      continue;
    }
    // Only when the refunds explain the difference to the cent.
    const lowerSpend = own && -spend! - p.amountCents === back.cents;
    const lowerTable = tableCents(p) - p.amountCents === back.cents;
    if (!lowerSpend && !lowerTable) continue;
    await atomic(db, async () => {
      if (lowerSpend) {
        await db.update(transactions).set({ amountCents: -p.amountCents }).where(eq(transactions.id, r.transactionId!));
        await db.update(receipts).set({ totalCents: p.amountCents }).where(eq(receipts.id, r.id));
      }
      if (lowerTable) await db.update(liabilityPurchases).set(tableFields(refundedTable(p.scheduleJson, back.cents))).where(eq(liabilityPurchases.id, p.id));
    });
    log.info('repair.payLater debt lowered by its refund', { debt: p.id, receipt: r.id });
    out.transactions++;
    out.plan = true;
  }
  if (await dropDoubled(db, now)) out.plan = true;
  // Rows an order took before they had a name, and that were filed all the same: post-processing files them again.
  const nameless = await db.update(transactions).set({ categoryId: null, subcategoryId: null, categorySource: null, promptVersion: null, needsReview: 0 })
    .where(and(eq(transactions.merchantKey, ''), isNotNull(transactions.categoryId), isNull(transactions.refundedAt), or(isNull(transactions.categorySource), ne(transactions.categorySource, 'manual')))).returning({ id: transactions.id });
  out.transactions += nameless.length + (await rematchReceipts(db, now, { full: true })).linked;
  await setSetting(db, PAY_LATER_MARKER, 'done');
  return out;
}

/** Debts a reset left without their order, beside the one the order made when it was read again: each such pair keeps the second. */
async function dropDoubled(db: Db, now: Date): Promise<number> {
  const all = await db.select().from(liabilityPurchases).where(eq(liabilityPurchases.source, 'mail')).orderBy(asc(liabilityPurchases.id));
  const taken = new Set<number>();
  let dropped = 0;
  for (const old of all.filter((p) => p.receiptId == null)) {
    // Its refunds are no longer known, nor whether the owner typed its amount: the order, read again, says it anew (recordOrderDebt).
    const over = tableCents(old) - old.amountCents;
    if (over > 0) {
      await db.update(liabilityPurchases).set(tableFields(refundedTable(old.scheduleJson, over))).where(eq(liabilityPurchases.id, old.id));
      log.info('repair.payLater instalments brought down to the debt', { debt: old.id });
    }
    if (old.firstDue == null) continue;
    const shop = storeKeyForName(old.merchant);
    const twin = all.find((p) => p.receiptId != null && !taken.has(p.id) && p.id > old.id && p.liabilityId === old.liabilityId && p.firstDue === old.firstDue && p.plan === old.plan && p.amountCents === old.amountCents && storeKeyForName(p.merchant) === shop);
    if (!twin || (await deletedOrderLike(db, shop, twin.receiptId!))) continue;
    taken.add(twin.id);
    await atomic(db, async () => {
      await db.delete(liabilityPurchases).where(eq(liabilityPurchases.id, old.id));
      await db.update(liabilityPurchases).set({ createdAt: old.createdAt }).where(eq(liabilityPurchases.id, twin.id)); // payments go to the oldest debt first
      await afterLiabilityChange(db, old.liabilityId, now);
    });
    log.info('repair.payLater doubled debt removed', { debt: old.id, kept: twin.id, liability: old.liabilityId, receipt: twin.receiptId });
    dropped++;
  }
  return dropped;
}

/** The owner deleted an order of this shop and day: the debt without an order may be that one's, not a double. */
async function deletedOrderLike(db: Db, shop: string, receiptId: number): Promise<boolean> {
  const [r] = await db.select({ day: receipts.purchasedAt }).from(receipts).where(eq(receipts.id, receiptId));
  const prefix = dismissedReceiptKey(`mail:${shop}|`);
  const keys = await db.select({ key: settings.key }).from(settings).where(and(gte(settings.key, prefix), lt(settings.key, `${prefix.slice(0, -1)}}`)));
  return keys.some((k) => k.key.endsWith(`|${r?.day.slice(0, 10)}`));
}
