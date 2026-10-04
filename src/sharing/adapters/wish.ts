import { eq } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { categories, wishlist } from '@/data/schema';
import { getSetting } from '@/data/repos/settings';
import { COOLOFF_DAYS, decideAfter } from '@/engine/wishlist';
import { amsterdamDay } from '@/lib/dates';
import { bindLink, localIdOf } from '../repo';
import type { Adapter } from './index';

const STATUSES = ['parked', 'bought', 'dropped'] as const;
type Status = (typeof STATUSES)[number];

/** The shareable view of a wish row (SHAREABLE_FIELDS.wish): never transactionId, never decideAfter. */
async function read(db: Db, id: number): Promise<Record<string, unknown> | null> {
  const [w] = await db
    .select({ label: wishlist.label, amountCents: wishlist.amountCents, url: wishlist.url, createdAt: wishlist.createdAt, status: wishlist.status, decidedAt: wishlist.decidedAt, categoryKey: categories.key })
    .from(wishlist).leftJoin(categories, eq(wishlist.categoryId, categories.id)).where(eq(wishlist.id, id));
  if (!w) return null;
  const { decidedAt, ...rest } = w;
  return { ...rest, categoryKey: w.categoryKey ?? null, ...(decidedAt ? { decidedAt } : {}) };
}

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v.slice(0, 500) : undefined);

/** Applies a member's change. Writes the row only: no outbox record (no echo). */
export const wishAdapter: Adapter = {
  type: 'wish',
  read,
  isPrivate: async (db, id) => ((await db.select({ p: wishlist.private }).from(wishlist).where(eq(wishlist.id, id)).limit(1))[0]?.p ?? 0) === 1,
  async apply(db, shareId, f, ctx) {
    const set: Partial<typeof wishlist.$inferInsert> = { updatedAt: ctx.now.toISOString() };
    if (str(f.label) !== undefined) set.label = str(f.label)!;
    if (typeof f.amountCents === 'number' && Number.isFinite(f.amountCents)) set.amountCents = Math.round(f.amountCents);
    if ('url' in f) set.url = str(f.url) ?? null;
    if (str(f.createdAt) !== undefined) set.createdAt = str(f.createdAt)!;
    if ('decidedAt' in f) set.decidedAt = str(f.decidedAt) ?? null;
    if (STATUSES.includes(f.status as Status)) set.status = f.status as Status;
    if ('categoryKey' in f) {
      const key = str(f.categoryKey);
      set.categoryId = key ? ((await db.select({ id: categories.id }).from(categories).where(eq(categories.key, key)).limit(1))[0]?.id ?? null) : null;
    }
    const have = await localIdOf(db, 'wish', shareId);
    if (have != null && (await db.select({ id: wishlist.id }).from(wishlist).where(eq(wishlist.id, have)).limit(1))[0]) {
      await db.update(wishlist).set(set).where(eq(wishlist.id, have));
      return { localId: have, area: 'plan' };
    }
    const amountCents = set.amountCents ?? 0;
    const cooloff = (await getSetting<number>(db, 'wishlist.cooloff_days')) ?? COOLOFF_DAYS;
    const [row] = await db.insert(wishlist).values({
      label: '', createdAt: ctx.now.toISOString(), status: 'parked', ...set, amountCents, shareId,
      decideAfter: decideAfter(amountCents, amsterdamDay(ctx.now), cooloff), // per phone: a received decideAfter is ignored
    }).returning({ id: wishlist.id });
    await bindLink(db, 'wish', row.id, shareId); // a tombstone of an earlier delete gives way to the re-added row
    return { localId: row.id, area: 'plan' };
  },
  async remove(db, id) {
    await db.delete(wishlist).where(eq(wishlist.id, id));
    return { area: 'plan' };
  },
  async *snapshot(db) {
    for (const r of await db.select({ id: wishlist.id }).from(wishlist).where(eq(wishlist.private, 0))) yield r.id;
  },
};
