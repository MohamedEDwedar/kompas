import { eq } from 'drizzle-orm';
import { log } from '@/lib/log';
import type { Db } from '@/data/db';
import { shareSettlements } from '@/data/schema';
import { bindLink, localIdOf } from '../repo';
import { onlyShareable } from '../shareable';
import { knownMemberIds, MAX_AMOUNT } from './split';
import type { Adapter } from './index';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The four fields of a settle, checked against the known members. Throws on anything wrong: nothing is written. */
export function validatedSettle(m: Record<string, unknown>, ids: readonly string[]) {
  const { fromId, toId, amountCents, day } = m;
  if (typeof fromId !== 'string' || typeof toId !== 'string' || !ids.includes(fromId) || !ids.includes(toId) || fromId === toId) throw new Error('settle: members');
  if (typeof amountCents !== 'number' || !Number.isSafeInteger(amountCents) || amountCents < 1 || amountCents > MAX_AMOUNT) throw new Error('settle: amount');
  if (typeof day !== 'string' || !DAY.test(day)) throw new Error('settle: day');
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
    let localId = await localIdOf(db, 'settle', shareId);
    const have = localId != null ? (await db.select().from(shareSettlements).where(eq(shareSettlements.id, localId)))[0] : undefined;
    const m = { ...(have ? { fromId: have.fromId, toId: have.toId, amountCents: have.amountCents, day: have.day } : {}), ...onlyShareable('settle', f) } as Record<string, unknown>;
    const set = validatedSettle(m, await knownMemberIds(db));
    // Ruling 8: only the member who received the money records it, so the row's author (its `_created` clock) must be the creditor.
    if (ctx.createdBy !== set.toId) { log.warn('share: settle by non-creditor dropped'); throw new Error('settle: not by the creditor'); }
    if (have) await db.update(shareSettlements).set(set).where(eq(shareSettlements.id, have.id));
    else {
      localId = (await db.insert(shareSettlements).values({ ...set, shareId, transactionId: null, createdAt: ctx.now.toISOString() }).returning({ id: shareSettlements.id }))[0].id;
      await bindLink(db, 'settle', localId, shareId);
    }
    return { localId: have?.id ?? localId!, area: 'plan' };
  },
  async remove(db, localId) {
    await db.delete(shareSettlements).where(eq(shareSettlements.id, localId));
    return { area: 'plan' };
  },
  async *snapshot(db) {
    for (const r of await db.select({ id: shareSettlements.id }).from(shareSettlements).where(eq(shareSettlements.private, 0))) yield r.id;
  },
};
