import { eq, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { categories, goals, wishlist } from '@/data/schema';
import { getSetting } from '@/data/repos/settings';
import { closePlan } from '@/data/repos/wishPlans';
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

/** This phone's saving plan for a wish that a member changed: it ends when they buy it or let it go, and stops at your part of a lower price. */
async function planOn(db: Db, w: typeof wishlist.$inferSelect, set: Partial<typeof wishlist.$inferInsert>, now: Date): Promise<{ savedCents?: number }> {
  if (w.goalId == null) return {};
  if (set.amountCents != null) await db.update(goals).set({ targetCents: sql`min(${goals.targetCents}, ${Math.min(w.yourCents ?? set.amountCents, set.amountCents)})` }).where(eq(goals.id, w.goalId));
  if (!set.status || set.status === 'parked') return {};
  const saved = await closePlan(db, w.goalId, amsterdamDay(set.decidedAt ? new Date(set.decidedAt) : now), now);
  return saved == null || set.status === 'dropped' ? {} : { savedCents: Math.min(saved, set.amountCents ?? w.amountCents) };
}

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
    const mine = have != null && (await db.select().from(wishlist).where(eq(wishlist.id, have)).limit(1))[0];
    if (mine) {
      await db.update(wishlist).set({ ...set, ...(await planOn(db, mine, set, ctx.now)) }).where(eq(wishlist.id, have));
      return { localId: mine.id, area: 'plan' };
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
  async remove(db, id, ctx) {
    await closePlan(db, (await db.select({ goalId: wishlist.goalId }).from(wishlist).where(eq(wishlist.id, id)))[0]?.goalId, amsterdamDay(ctx.now), ctx.now);
    await db.delete(wishlist).where(eq(wishlist.id, id));
    return { area: 'plan' };
  },
  async *snapshot(db) {
    for (const r of await db.select({ id: wishlist.id }).from(wishlist).where(eq(wishlist.private, 0))) yield r.id;
  },
};
