import { and, eq, isNotNull, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { liabilities, liabilityPayments, liabilityPurchases, receipts, transactions } from '../schema';
import { allRefunded, deriveRemaining, scheduleOf, tableAsOrdered, type OwedOrder, type RefundedOrder } from '@/engine/outstanding';
import { addDays, amsterdamDay } from '@/lib/dateMath';

// What the order's mail said (receipts.raw_json, whatever a refund or the owner made of the receipt since); null when there is none.
const said = (path: string) => sql`case when json_valid(${receipts.rawJson}) then json_extract(${receipts.rawJson}, ${path}) end`;
const saidTotal = sql<number | null>`${said('$.total_cents')}`;
const saidPlan = sql<string | null>`${said('$.bnpl')}`;

/** The orders of one provider as the payments are divided over them: when each was placed, and what it was before a part refund. */
async function owedOrders(db: Db, liabilityId: number): Promise<(OwedOrder & { remainingCents: number })[]> {
  const rows = await db.select({ p: liabilityPurchases, bought: receipts.purchasedAt, edited: receipts.ownerEditedAt, total: saidTotal, plan: saidPlan, spent: transactions.bookingDate }).from(liabilityPurchases)
    .leftJoin(receipts, eq(receipts.id, liabilityPurchases.receiptId)).leftJoin(transactions, eq(transactions.id, liabilityPurchases.transactionId))
    .where(eq(liabilityPurchases.liabilityId, liabilityId));
  return rows.map(({ p, bought, edited, total, plan, spent }) => {
    // Without its receipt or its spend row (a reset): the debt was made when the mail was read, and pay later falls due 30 days after the order.
    const made = amsterdamDay(new Date(p.createdAt));
    const due = p.firstDue && (p.plan === 'pay_later_30' ? addDays(p.firstDue, -30) : p.firstDue);
    const day = (bought ?? spent ?? (due && due < made ? due : made)).slice(0, 10);
    const lowered = bought != null && edited == null && total != null && Number(total) > p.amountCents;
    return {
      id: p.id, amountCents: p.amountCents, createdAt: p.createdAt, remainingCents: p.remainingCents, day,
      ...(lowered ? { orderedCents: Number(total), table: tableAsOrdered(Number(total), plan, day) } : { table: scheduleOf(p) }),
    };
  });
}

/** The orders of one provider that were refunded in full: their debts are gone, their receipts say what they were. */
async function refundedOrders(db: Db, provider: string): Promise<RefundedOrder[]> {
  const rows = await db.select({ day: receipts.purchasedAt, refundedAt: receipts.refundedAt, cents: receipts.totalCents, total: saidTotal, plan: saidPlan }).from(receipts)
    .where(and(eq(receipts.source, 'mail'), eq(receipts.paymentMethod, provider), isNotNull(receipts.refundedAt)));
  return rows.map((r) => {
    const day = r.day.slice(0, 10), totalCents = Math.max(r.cents, Number(r.total ?? 0));
    return { day, refundedAt: r.refundedAt!, totalCents, table: tableAsOrdered(totalCents, r.plan, day) };
  });
}

/**
 * Called after a liability's purchases or payments changed (and by the receipts lane after a refund or an undo). The open remainders are
 * derived (engine/outstanding.ts says which order a payment paid; never below zero); the balance follows them unless the owner typed it;
 * with no purchase known and none typed it is unknown (shown as "balance unknown · Edit", counted as 0), unless every payment was for an
 * order that was refunded.
 */
export async function afterLiabilityChange(db: Db, liabilityId: number, now: Date): Promise<void> {
  const [l] = await db.select().from(liabilities).where(eq(liabilities.id, liabilityId));
  if (!l) return;
  const orders = await owedOrders(db, liabilityId);
  const payments = await db.select({ day: liabilityPayments.date, amountCents: liabilityPayments.amountCents }).from(liabilityPayments).where(eq(liabilityPayments.liabilityId, liabilityId));
  const refunded = payments.length ? await refundedOrders(db, l.provider) : [];
  const { remaining, balanceCents } = deriveRemaining(orders, payments, refunded);
  for (const p of orders) if (remaining.get(p.id) !== p.remainingCents) await db.update(liabilityPurchases).set({ remainingCents: remaining.get(p.id)! }).where(eq(liabilityPurchases.id, p.id));
  if (l.balanceSource === 'owner') return;
  const known = orders.length > 0 || allRefunded(payments, refunded);
  await db.update(liabilities).set(known
    ? { balanceSource: 'derived' as const, currentBalanceCents: balanceCents, openingBalanceCents: orders.reduce((a, p) => a + p.amountCents, 0), updatedAt: now.toISOString() }
    : { balanceSource: 'unknown' as const, currentBalanceCents: 0, updatedAt: now.toISOString() }).where(eq(liabilities.id, liabilityId));
}
