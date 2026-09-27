import { inArray } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { transactions } from '@/data/schema';
import { linkWishTransaction, listWishes } from '@/data/repos/wishlist';
import { matchWish } from '@/engine/wishlist';
import { log } from '@/lib/log';

/** Phase 6b (§15.5): a new debit that pays a parked wish (or one bought by hand, not linked yet) closes it. */
export async function matchWishes(db: Db, newTransactionIds: number[], now: Date): Promise<number> {
  if (!newTransactionIds.length) return 0;
  const open = (await listWishes(db)).filter((w) => w.status === 'parked' || (w.status === 'bought' && w.transactionId == null));
  if (!open.length) return 0;
  const rows = await db.select().from(transactions).where(inArray(transactions.id, newTransactionIds));
  let linked = 0;
  for (const t of rows) {
    const w = matchWish(open, { id: t.id, amountCents: t.amountCents, displayName: t.displayName ?? t.counterpartyName ?? t.descriptionRaw, bookingDate: t.bookingDate });
    if (!w) continue;
    await linkWishTransaction(db, w.id, t.id, now);
    open.splice(open.indexOf(w), 1);
    linked++;
  }
  if (linked) log.info('wishes matched', { linked });
  return linked;
}
