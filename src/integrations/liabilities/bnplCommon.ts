import type { Db } from '@/data/db';
import { debtTypedAt, liabilityForProvider, lowerTypedBalance, recordOrderDebt, type Instalment } from '@/data/repos/liabilities';
import { and, eq, isNull, or, sql } from 'drizzle-orm';
import { atomic } from '@/data/atomic';
import { categoryIdByKey } from '@/data/repos/categories';
import { afterLiabilityChange, placedOn } from '@/data/repos/liabilityLedger';
import { firstMailDays } from '@/data/repos/mail';
import { bookReceiptSpend, removeReceiptSpend, setReceiptPaymentMethod, stampOwnerEdit } from '@/data/repos/receipts';
import { getRules } from '@/data/repos/rules';
import { liabilityPurchases, receipts, transactions } from '@/data/schema';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { storeKeyForName } from '@/normalise/merchant';
import { addDays } from '@/lib/dateMath';
import type { Extraction } from '@/integrations/mail/extract';

// Phase 6c Task 7 (phone spec §24.3): what every buy-now-pay-later provider shares.
export type BnplPlan = 'pay_later_30' | 'pay_in_3' | 'financing';

/** pay_in_3: today, +30 and +60 days, the cents split so the parts add up exactly; pay_later_30: one part at +30. */
export function instalmentSchedule(totalCents: number, plan: 'pay_later_30' | 'pay_in_3', purchasedAt: string): Instalment[] {
  if (plan === 'pay_later_30') return [{ due: addDays(purchasedAt, 30), amountCents: totalCents }];
  const part = Math.floor(totalCents / 3);
  const rest = totalCents - part * 3;
  return [0, 30, 60].map((d, i) => ({ due: addDays(purchasedAt, d), amountCents: part + (i < rest ? 1 : 0) }));
}

const PLAN_OF: Record<BnplPlan, 'pay_later_30' | 'in_3' | 'financing'> = { pay_later_30: 'pay_later_30', pay_in_3: 'in_3', financing: 'financing' };

/**
 * A purchase the e-mail says was paid with this provider: the spend counts now (a manual spend row on the order day, in its category:
 * no bank row will carry the full amount) and the provider's balance carries what is still owed, with the instalment table from the
 * mail (else the plan's). Idempotent per receipt; an order read again after a reset takes its own debt back.
 */
export async function applyMailPurchase(db: Db, provider: { id: string; displayName: string }, receiptId: number, e: Extraction, now: Date): Promise<void> {
  const [r] = await db.select().from(receipts).where(eq(receipts.id, receiptId));
  if (!r) return;
  const [done] = await db.select({ id: liabilityPurchases.id }).from(liabilityPurchases).where(eq(liabilityPurchases.receiptId, receiptId));
  if (done) return;
  const plan: BnplPlan = e.bnpl?.plan ?? 'pay_later_30';
  // A later mail may have made the receipt, dated by its arrival: the day this one states is the order's.
  const bought = r.purchasedAt.slice(0, 10);
  const day = e.purchased_at && e.purchased_at < bought ? e.purchased_at : bought;
  const schedule = e.bnpl?.instalments.length
    ? e.bnpl.instalments.map((i) => ({ due: i.due, amountCents: i.amount_cents }))
    : plan === 'financing' ? [] : instalmentSchedule(r.totalCents, plan, day);
  const liabilityId = await liabilityForProvider(db, provider.id, provider.displayName, now);
  if (liabilityId == null) return; // the owner deleted this provider: its orders stay plain receipts
  const key = storeKeyForName(r.merchant);
  const categoryId = (await getRules(db, [key])).get(key)?.categoryId ?? (await categoryIdByKey(db, CATEGORY_KEY.other));
  const transactionId = await bookReceiptSpend(db, receiptId, categoryId, now);
  await recordOrderDebt(db, { liabilityId, merchant: r.merchant, amountCents: r.totalCents, plan: PLAN_OF[plan], schedule, source: 'mail', categoryId, transactionId, purchasedAt: day, dayStated: e.purchased_at != null, receiptId }, now);
  await setReceiptPaymentMethod(db, receiptId, provider.id);
}

/**
 * The spend of pay-later orders that have none: read before there was an account, or deleted by "Reset transactions". Books each on its
 * order day as applyMailPurchase does; one that is booked, but whose debt does not say so (a stop in between), is joined to it. One
 * statement when there is nothing to do.
 */
export async function bookMissingSpend(db: Db, now: Date): Promise<number> {
  const open = await db.select({ id: liabilityPurchases.id, receiptId: receipts.id, categoryId: liabilityPurchases.categoryId }).from(liabilityPurchases)
    .innerJoin(receipts, eq(receipts.id, liabilityPurchases.receiptId)).leftJoin(transactions, eq(transactions.id, receipts.transactionId))
    .where(and(isNull(liabilityPurchases.transactionId), isNull(receipts.refundedAt), or(isNull(receipts.transactionId), sql`${transactions.dedupeHash} = 'receipt:' || ${receipts.id}`), sql`exists (select 1 from accounts)`));
  const other = open.length ? await categoryIdByKey(db, CATEGORY_KEY.other) : null;
  for (const p of open) await db.update(liabilityPurchases).set({ transactionId: await bookReceiptSpend(db, p.receiptId, p.categoryId ?? other, now) }).where(eq(liabilityPurchases.id, p.id));
  return open.length;
}

/**
 * The instalment table after a refund: off the last instalment first, so that the next payment is never shown too low; one that reaches
 * zero goes. Null when nothing is left of the table (the plan's own is used then).
 */
export function refundedTable(json: string | null, cents: number): Instalment[] | null {
  const table = json ? (JSON.parse(json) as Instalment[]) : [];
  let left = cents;
  const rest = [...table].sort((a, b) => b.due.localeCompare(a.due)).map((i) => {
    const cut = Math.min(left, i.amountCents);
    left -= cut;
    return { ...i, amountCents: i.amountCents - cut };
  });
  const open = rest.filter((i) => i.amountCents > 0).reverse();
  return open.length ? open : null;
}
export const tableFields = (t: Instalment[] | null) => (t ? { scheduleJson: JSON.stringify(t), firstDue: t[0].due, instalments: t.length } : { scheduleJson: null });

/**
 * A refund of a pay-later order lowers what is owed there (the order shrinks, or goes when refunded in full), and its instalments. `at`: when
 * its mail came. An amount the owner typed after that has the refund in it and stays; not when the whole order was refunded, then nothing is owed.
 */
export async function refundPayLater(db: Db, receiptId: number, cents: number, now: Date, at = now.toISOString()): Promise<void> {
  const [r] = await db.select({ day: receipts.purchasedAt, refundedAt: receipts.refundedAt }).from(receipts).where(eq(receipts.id, receiptId));
  const debts = await db.select().from(liabilityPurchases).where(eq(liabilityPurchases.receiptId, receiptId));
  const firstMail = debts.length ? (await firstMailDays(db, [receiptId])).get(receiptId) : undefined;
  for (const p of debts) {
    const cut = Math.min(cents, p.amountCents);
    await lowerTypedBalance(db, p.liabilityId, { orderedOn: placedOn(r.day, p.firstDue, firstMail), cents: cut, openCents: Math.min(cut, p.remainingCents), refundedAt: at });
    const typedAt = await debtTypedAt(db, p.id);
    if (typedAt && !r.refundedAt && Date.parse(at) <= Date.parse(typedAt)) continue;
    if (cut >= p.amountCents) await db.delete(liabilityPurchases).where(eq(liabilityPurchases.id, p.id));
    else await db.update(liabilityPurchases).set({ amountCents: p.amountCents - cut, remainingCents: Math.max(0, p.remainingCents - cut), ...tableFields(refundedTable(p.scheduleJson, cut)) }).where(eq(liabilityPurchases.id, p.id));
    await afterLiabilityChange(db, p.liabilityId, now);
  }
}

/** "Not pay later": the debt goes, and so does the spend row; the receipt stays and waits for its bank debit. */
export async function undoPayLater(db: Db, receiptId: number, now: Date): Promise<void> {
  const rows = await db.select().from(liabilityPurchases).where(eq(liabilityPurchases.receiptId, receiptId));
  await atomic(db, async () => {
    await removeReceiptSpend(db, receiptId);
    for (const p of rows) await db.delete(liabilityPurchases).where(eq(liabilityPurchases.id, p.id));
    await setReceiptPaymentMethod(db, receiptId, 'unknown');
    await stampOwnerEdit(db, receiptId);
  });
  for (const id of new Set(rows.map((p) => p.liabilityId))) await afterLiabilityChange(db, id, now);
}
