import { and, eq } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { tasks } from '@/data/schema';
import { bindLink, localIdOf } from '../repo';
import { onlyShareable } from '../shareable';
import type { Adapter } from './index';

const KINDS = ['appointment', 'action'] as const;
const STATUSES = ['open', 'done', 'dismissed'] as const;
const text = (v: unknown, max: number): string | undefined => (typeof v === 'string' ? v.slice(0, max) : undefined);
const when = (v: unknown, re: RegExp): string | null | undefined => (v === null ? null : typeof v === 'string' && re.test(v) ? v : undefined);
const MINUTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const nullableText = (v: unknown, max: number): string | null | undefined => (v === null ? null : text(v, max));

/** The to-do's own fields, each checked: an enum outside its values, a malformed date or a text over its limit is left out. */
function validFields(fields: Record<string, unknown>): Partial<typeof tasks.$inferInsert> {
  const f = onlyShareable('task', fields);
  const out: Partial<typeof tasks.$inferInsert> = {};
  if (KINDS.includes(f.kind as never)) out.kind = f.kind as (typeof KINDS)[number];
  if (STATUSES.includes(f.status as never)) out.status = f.status as (typeof STATUSES)[number];
  if (text(f.title, 200) !== undefined) out.title = text(f.title, 200)!;
  if (nullableText(f.summary, 140) !== undefined) out.summary = nullableText(f.summary, 140)!;
  if (nullableText(f.place, 200) !== undefined) out.place = nullableText(f.place, 200)!;
  if (when(f.startsAt, MINUTE) !== undefined) out.startsAt = when(f.startsAt, MINUTE)!;
  if (when(f.endsAt, MINUTE) !== undefined) out.endsAt = when(f.endsAt, MINUTE)!;
  if (when(f.dueAt, DAY) !== undefined) out.dueAt = when(f.dueAt, DAY)!;
  if (when(f.dueTime, /^\d{2}:\d{2}$/) !== undefined) out.dueTime = when(f.dueTime, /^\d{2}:\d{2}$/)!;
  if (nullableText(f.notes, 1000) !== undefined) out.notes = nullableText(f.notes, 1000)!;
  if (nullableText(f.doneAt, 40) !== undefined) out.doneAt = nullableText(f.doneAt, 40)!;
  return out;
}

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
    const set = { ...validFields(fields), updatedAt: ctx.now.toISOString() };
    let localId = await localIdOf(db, 'task', shareId);
    if (localId != null) await db.update(tasks).set(set).where(and(eq(tasks.id, localId), eq(tasks.source, 'manual')));
    else {
      localId = (await db.insert(tasks).values({ kind: 'action', title: '', createdAt: ctx.now.toISOString(), ...set, source: 'manual', mailMessageId: null, sender: '', confidence: 1, needsCheck: 0, urgency: 0, sourceRef: null, shareId }).returning({ id: tasks.id }))[0].id;
      await bindLink(db, 'task', localId, shareId); // a tombstone of an earlier delete gives way to the re-added row
    }
    return { localId, area: 'tasks' };
  },
  async remove(db, localId) {
    await db.delete(tasks).where(and(eq(tasks.id, localId), eq(tasks.source, 'manual')));
    return { area: 'tasks' };
  },
  async *snapshot(db) {
    for (const r of await db.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.source, 'manual'), eq(tasks.private, 0)))) yield r.id;
  },
};
