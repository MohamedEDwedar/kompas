import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { mailMessages, receipts } from '@/data/schema';
import { orderNumber } from '@/data/repos/receipts';
import { getSetting, setSetting } from '@/data/repos/settings';
import { isCancelledOrder } from '@/integrations/mail/classify';
import { cancelOrder } from '@/integrations/mail/match';
import { amsterdamDay } from '@/lib/dates';

export const CANCELLED_MARKER = 'mail.cancelled.v1';

/**
 * Once (25 Dec 2026): a cancellation was read as its order once more, so an order that was never charged kept counting. The mails are stored
 * with their subject and the order they were read as, so no mail is read again and nothing is asked. An order goes when its newest mail says
 * by its subject that it was cancelled, no bank row pays it and the owner did not change it; one paid later only with a number that names it.
 */
export async function repairCancelled(db: Db, now: Date): Promise<{ orders: number; plan: boolean }> {
  const out = { orders: 0, plan: false };
  if ((await getSetting<string>(db, CANCELLED_MARKER)) === 'done') return out;
  const mails = await db.select({
    id: receipts.id, number: receipts.orderId, day: receipts.purchasedAt, subject: mailMessages.subject, at: mailMessages.receivedAt,
    paidLater: sql<number>`exists (select 1 from liability_purchases where receipt_id = ${receipts.id})`,
  }).from(mailMessages).innerJoin(receipts, eq(receipts.id, mailMessages.purchaseId))
    .where(and(eq(receipts.source, 'mail'), isNull(receipts.refundedAt), isNull(receipts.ownerEditedAt), isNotNull(mailMessages.processedAt)));
  const newest = new Map<number, (typeof mails)[number]>();
  for (const m of mails) if (!newest.has(m.id) || Date.parse(m.at) > Date.parse(newest.get(m.id)!.at)) newest.set(m.id, m);
  for (const m of newest.values()) {
    const day = amsterdamDay(new Date(m.at));
    if (!isCancelledOrder(m.subject) || day < m.day.slice(0, 10) || (m.paidLater && !orderNumber(m.number))) continue;
    if (!(await cancelOrder(db, m.id, day, m.at, now))) continue; // logs it, by id
    out.orders++;
    if (m.paidLater) out.plan = true;
  }
  await setSetting(db, CANCELLED_MARKER, 'done');
  return out;
}
