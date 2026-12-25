import { and, asc, eq, gte, lte, sql, type SQL } from 'drizzle-orm';
import { COOLOFF_DAYS, decideAfter, extendDecide, type WishRow } from '@/engine/wishlist';
import { amsterdamDay } from '@/lib/dates';
import { getSetting } from './settings';
import { dropPendingAlerts } from './alerts';
import { recordLocalChange } from '@/sharing/record';
import type { Db } from '../db';
import { categories, wishlist } from '../schema';

export interface WishlistRow {
  id: number;
  label: string;
  amountCents: number;
  categoryKey: string | null;
  decideAfter: string;
  status: 'parked' | 'bought' | 'dropped';
  createdAt: string;
}

/**
 * A condition on `wishlist`: not a wish that another member of the household marked as bought. They pay for it, so it is no spending here. The clock of the row's
 * `status` says who wrote it last; one from before the wish was decided is of an earlier status, and the decision is this phone's own (sharing was off then).
 */
export const OWN_WISH: SQL = sql`not exists (select 1 from share_links l join share_fields f on f.share_id = l.share_id and f.field = 'status'
  where l.entity_type = 'wish' and l.local_id = wishlist.id and substr(f.hlc, 21) <> (select my_member_id from share_household limit 1)
    and cast(substr(f.hlc, 1, 13) as integer) >= 1000 * strftime('%s', wishlist.decided_at))`;

export async function listWishlist(db: Db): Promise<WishlistRow[]> {
  const rows = await db
    .select({ id: wishlist.id, label: wishlist.label, amountCents: wishlist.amountCents, decideAfter: wishlist.decideAfter, status: wishlist.status, createdAt: wishlist.createdAt, categoryKey: categories.key })
    .from(wishlist)
    .leftJoin(categories, eq(wishlist.categoryId, categories.id));
  return rows.map((w) => ({ ...w, categoryKey: w.categoryKey ?? null }));
}

// Phase 6b Task 4 (§15.5): the full rows, and the Wish / WishDecide sheets' writes.
export async function listWishes(db: Db): Promise<WishRow[]> {
  const rows = await db.select().from(wishlist).orderBy(asc(wishlist.id));
  return rows.map((w) => ({ id: w.id, label: w.label, amountCents: w.amountCents, categoryId: w.categoryId, url: w.url, createdAt: w.createdAt, decideAfter: w.decideAfter, status: w.status, decidedAt: w.decidedAt, transactionId: w.transactionId }));
}

export async function addWish(db: Db, w: { label: string; amountCents: number; categoryId?: number | null; url?: string | null }, now: Date): Promise<number> {
  const cooloff = (await getSetting<number>(db, 'wishlist.cooloff_days')) ?? COOLOFF_DAYS;
  const [row] = await db.insert(wishlist).values({
    label: w.label, amountCents: w.amountCents, categoryId: w.categoryId ?? null, url: w.url ?? null,
    createdAt: now.toISOString(), decideAfter: decideAfter(w.amountCents, amsterdamDay(now), cooloff), status: 'parked', updatedAt: now.toISOString(),
  }).returning({ id: wishlist.id });
  await recordLocalChange(db, 'wish', row.id, 'created', now);
  return row.id;
}

/** Gekocht / Laten gaan close the wish; Nog 7 dagen moves its decide date and returns it. */
export async function decideWish(db: Db, id: number, outcome: 'bought' | 'dropped' | 'wait', now: Date): Promise<string | null> {
  await dropPendingAlerts(db, `wish_decide:${id}:`, now); // the next evaluation writes the new date, if any
  if (outcome === 'wait') {
    const [w] = await db.select({ d: wishlist.decideAfter }).from(wishlist).where(eq(wishlist.id, id));
    if (!w) return null;
    const next = extendDecide(w.d > amsterdamDay(now) ? w.d : amsterdamDay(now));
    await db.update(wishlist).set({ decideAfter: next, updatedAt: now.toISOString() }).where(eq(wishlist.id, id));
    return next;
  }
  await db.update(wishlist).set({ status: outcome, decidedAt: now.toISOString(), updatedAt: now.toISOString() }).where(eq(wishlist.id, id));
  await recordLocalChange(db, 'wish', id, { status: outcome, decidedAt: now.toISOString() }, now);
  return null;
}

export async function linkWishTransaction(db: Db, id: number, transactionId: number, now: Date): Promise<void> {
  await db.update(wishlist).set({ status: 'bought', transactionId, decidedAt: now.toISOString(), updatedAt: now.toISOString() }).where(eq(wishlist.id, id));
  await recordLocalChange(db, 'wish', id, { status: 'bought', decidedAt: now.toISOString() }, now); // the transaction id never leaves the phone
}

/** Phase 8 (chat): the same wish parked less than a minute ago, so a repeated tool call adds it once. */
export async function recentWishId(db: Db, label: string, amountCents: number, now: Date): Promise<number | null> {
  const since = new Date(now.getTime() - 60_000).toISOString();
  const [row] = await db.select({ id: wishlist.id }).from(wishlist).where(and(eq(wishlist.label, label), eq(wishlist.amountCents, amountCents), gte(wishlist.createdAt, since), lte(wishlist.createdAt, now.toISOString()))).limit(1);
  return row?.id ?? null;
}

/** The day a wish may be decided on. */
export async function wishDecideAfter(db: Db, id: number): Promise<string> {
  const [row] = await db.select({ decideAfter: wishlist.decideAfter }).from(wishlist).where(eq(wishlist.id, id));
  if (!row) throw new Error(`unknown wish ${id}`);
  return row.decideAfter;
}
