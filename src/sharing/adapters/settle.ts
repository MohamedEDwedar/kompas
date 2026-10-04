import { eq } from 'drizzle-orm';
import { log } from '@/lib/log';
import type { Db } from '@/data/db';
import { shareSettlements } from '@/data/schema';
import { bindLink, localIdOf } from '../repo';
import { onlyShareable } from '../shareable';
import { amsterdamDay } from '@/lib/dateMath';
import { getClock } from '@/lib/clock';
import { knownMemberIds, MAX_AMOUNT, MissingMemberError, validDay } from './split';
import type { Adapter } from './index';

/** The four fields of a settle, checked against the known members. Throws on anything wrong: nothing is written. */
export function validatedSettle(m: Record<string, unknown>, ids: readonly string[], today: string = amsterdamDay(getClock()())) {
  const { fromId, toId, amountCents, day } = m;
  if ([fromId, toId].some((x) => typeof x === 'string' && !ids.includes(x))) throw new MissingMemberError();
  if (typeof fromId !== 'string' || typeof toId !== 'string' || !ids.includes(fromId) || !ids.includes(toId) || fromId === toId) throw new Error('settle: members');
  if (typeof amountCents !== 'number' || !Number.isSafeInteger(amountCents) || amountCents < 1 || amountCents > MAX_AMOUNT) throw new Error('settle: amount');
  if (!validDay(day, today)) throw new Error('settle: day');
  return { fromId, toId, amountCents, day };
}

/** A settle-up: `fromId` paid `toId`. Always on. The matched bank credit (`transactionId`) is local and never travels. */
export const settleAdapter: Adapter = {
  type: 'settle',
  async read(db, id) {
    const r = (await db.select().from(shareSettlements).where(eq(shareSettlements.id, id)))[0];
    return r ? onlyShareable('settle', r) : null;
  },
  isPrivate: async (db, id) => ((await db.select({ p: shareSettlements.private }).from(shareSettlements).where(eq(shareSettlements.id, id)))[0]?.p ?? 0) === 1,
  async apply(db: Db, shareId, f, ctx) {
    // A recorded settle never changes (the money moved once): a correction is the creditor deleting it and recording a new one.
    if ((await localIdOf(db, 'settle', shareId)) != null) throw new Error('settle: immutable');
    const set = validatedSettle({ ...onlyShareable('settle', f) } as Record<string, unknown>, await knownMemberIds(db), amsterdamDay(ctx.now));
    // Ruling 8: only the member who received the money records it, so the row's author (its `_created` clock) and the writer of every field must be the creditor.
    if (ctx.createdBy !== set.toId || ctx.changedBy?.some((m) => m !== set.toId)) { log.warn('share: settle by non-creditor dropped'); throw new Error('settle: not by the creditor'); }
    const localId = (await db.insert(shareSettlements).values({ ...set, shareId, transactionId: null, createdAt: ctx.now.toISOString() }).returning({ id: shareSettlements.id }))[0].id;
    await bindLink(db, 'settle', localId, shareId);
    return { localId, area: 'plan' };
  },
  async remove(db, localId, ctx) {
    const row = (await db.select({ toId: shareSettlements.toId }).from(shareSettlements).where(eq(shareSettlements.id, localId)))[0];
    if (row && ctx.changedBy?.some((m) => m !== row.toId)) { log.warn('share: settle deleted by non-creditor dropped'); throw new Error('settle: not by the creditor'); }
    await db.delete(shareSettlements).where(eq(shareSettlements.id, localId));
    return { area: 'plan' };
  },
  async *snapshot(db) {
    for (const r of await db.select({ id: shareSettlements.id }).from(shareSettlements).where(eq(shareSettlements.private, 0))) yield r.id;
  },
};
