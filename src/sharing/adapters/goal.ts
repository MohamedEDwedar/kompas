import { eq } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { goals, shareLinks } from '@/data/schema';
import { localIdOf } from '../repo';
import { onlyShareable } from '../shareable';
import type { Adapter } from './index';

/** Savings goals: the goal row and its amounts only (R6). The savings account link and the buffer flag never leave the phone. */
export const goalAdapter: Adapter = {
  type: 'goal',
  read: async (db, id) => {
    const g = (await db.select().from(goals).where(eq(goals.id, id)))[0];
    return g ? onlyShareable('goal', g) : null;
  },
  isPrivate: async (db, id) => ((await db.select({ p: goals.private }).from(goals).where(eq(goals.id, id)))[0]?.p ?? 0) === 1,
  async apply(db: Db, shareId, fields, ctx) {
    const f = onlyShareable('goal', fields) as Partial<typeof goals.$inferInsert>;
    const set = { ...f, updatedAt: ctx.now.toISOString() };
    let localId = await localIdOf(db, 'goal', shareId);
    if (localId != null) await db.update(goals).set(set).where(eq(goals.id, localId));
    else {
      // A received goal has no account link and is never the buffer: its saved amount is the shared manual balance.
      localId = (await db.insert(goals).values({ label: '', targetCents: 0, monthlyContributionCents: 0, ...set, savingsAccountId: null, isBuffer: 0, shareId }).returning({ id: goals.id }))[0].id;
      await db.delete(shareLinks).where(eq(shareLinks.shareId, shareId)); // a tombstone of an earlier delete gives way to the re-added row
      await db.insert(shareLinks).values({ entityType: 'goal', localId, shareId });
    }
    return { localId, area: 'plan' };
  },
  // Goals are deactivated, never deleted; a member's delete deactivates the local copy.
  async remove(db, localId, ctx) {
    await db.update(goals).set({ active: 0, updatedAt: ctx.now.toISOString() }).where(eq(goals.id, localId));
    return { area: 'plan' };
  },
};
