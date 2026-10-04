import { and, eq } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { shareLinks, tasks } from '@/data/schema';
import { localIdOf } from '../repo';
import { onlyShareable } from '../shareable';
import type { Adapter } from './index';

/** Owner-typed to-dos only (R6/C4): a mail task is private by this check, so it never produces a record. */
export const taskAdapter: Adapter = {
  type: 'task',
  read: async (db, id) => {
    const t = (await db.select().from(tasks).where(eq(tasks.id, id)))[0];
    return t ? onlyShareable('task', t) : null;
  },
  isPrivate: async (db, id) => {
    const t = (await db.select({ s: tasks.source, p: tasks.private }).from(tasks).where(eq(tasks.id, id)))[0];
    return !t || t.s !== 'manual' || t.p === 1;
  },
  async apply(db: Db, shareId, fields, ctx) {
    const f = onlyShareable('task', fields) as Partial<typeof tasks.$inferInsert>;
    const set = { ...f, updatedAt: ctx.now.toISOString() };
    let localId = await localIdOf(db, 'task', shareId);
    if (localId != null) await db.update(tasks).set(set).where(and(eq(tasks.id, localId), eq(tasks.source, 'manual')));
    else {
      localId = (await db.insert(tasks).values({ kind: 'action', title: '', createdAt: ctx.now.toISOString(), ...set, source: 'manual', mailMessageId: null, sender: '', confidence: 1, needsCheck: 0, urgency: 0, sourceRef: null, shareId }).returning({ id: tasks.id }))[0].id;
      await db.delete(shareLinks).where(eq(shareLinks.shareId, shareId)); // a tombstone of an earlier delete gives way to the re-added row
      await db.insert(shareLinks).values({ entityType: 'task', localId, shareId });
    }
    return { localId, area: 'tasks' };
  },
  async remove(db, localId) {
    await db.delete(tasks).where(and(eq(tasks.id, localId), eq(tasks.source, 'manual')));
    return { area: 'tasks' };
  },
};
