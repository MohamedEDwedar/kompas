import { and, eq } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { goals } from '@/data/schema';
import { bindLink, localIdOf } from '../repo';
import { onlyShareable } from '../shareable';
import type { Adapter } from './index';

const cents = (v: unknown): number | undefined => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= 1e12 ? v : undefined);
const day = (v: unknown): string | null | undefined => (v === null ? null : typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);

/** The goal's own fields, each checked: a number that is not a safe whole amount, a text over its limit or a flag that is not 0/1 is left out. */
function validFields(fields: Record<string, unknown>): Partial<typeof goals.$inferInsert> {
  const f = onlyShareable('goal', fields);
  const out: Partial<typeof goals.$inferInsert> = {};
  if (typeof f.label === 'string') out.label = f.label.slice(0, 200);
  if (cents(f.targetCents) !== undefined) out.targetCents = cents(f.targetCents)!;
  if (cents(f.monthlyContributionCents) !== undefined) out.monthlyContributionCents = cents(f.monthlyContributionCents)!;
  if (day(f.deadline) !== undefined) out.deadline = day(f.deadline)!;
  if (f.manualBalanceCents === null) out.manualBalanceCents = null;
  else if (cents(f.manualBalanceCents) !== undefined) out.manualBalanceCents = cents(f.manualBalanceCents)!;
  if (f.active === 0 || f.active === 1 || f.active === true || f.active === false) out.active = f.active ? 1 : 0;
  return out;
}

/** Savings goals: the goal row and its amounts only (R6). The savings account link and the buffer flag never leave the phone. */
export const goalAdapter: Adapter = {
  type: 'goal',
  read: async (db, id) => {
    const g = (await db.select().from(goals).where(eq(goals.id, id)))[0];
    return g ? onlyShareable('goal', g) : null;
  },
  isPrivate: async (db, id) => ((await db.select({ p: goals.private }).from(goals).where(eq(goals.id, id)))[0]?.p ?? 0) === 1,
  async apply(db: Db, shareId, fields, ctx) {
    const set = { ...validFields(fields), updatedAt: ctx.now.toISOString() };
    let localId = await localIdOf(db, 'goal', shareId);
    if (localId != null) await db.update(goals).set(set).where(eq(goals.id, localId));
    else {
      // A received goal has no account link and is never the buffer: its saved amount is the shared manual balance.
      localId = (await db.insert(goals).values({ label: '', targetCents: 0, monthlyContributionCents: 0, ...set, savingsAccountId: null, isBuffer: 0, shareId }).returning({ id: goals.id }))[0].id;
      await bindLink(db, 'goal', localId, shareId); // a tombstone of an earlier delete gives way to the re-added row
    }
    return { localId, area: 'plan' };
  },
  // Goals are deactivated, never deleted; a member's delete deactivates the local copy.
  async remove(db, localId, ctx) {
    await db.update(goals).set({ active: 0, updatedAt: ctx.now.toISOString() }).where(eq(goals.id, localId));
    return { area: 'plan' };
  },
  async *snapshot(db) {
    for (const r of await db.select({ id: goals.id }).from(goals).where(and(eq(goals.private, 0), eq(goals.active, 1), eq(goals.isBuffer, 0)))) yield r.id;
  },
};
