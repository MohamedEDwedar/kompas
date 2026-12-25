import { and, eq, gte, inArray, isNull, or, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { calendarEvents, tasks } from '../schema';
import { pastWhere, type TaskRow } from './tasks';
import type { AgendaTask } from '@/engine/agenda';
import type { ReminderEvent } from '@/engine/agendaPayments';

// Agenda reads (spec §4). One statement per source; the engine does the dating. Outstanding items come from loadInstalmentFacts (liabilities.ts).
const day = sql<string | null>`coalesce(substr(${tasks.startsAt}, 1, 10), ${tasks.dueAt})`;

/** `ownerEdited`: the owner changed the item of a mail, so its words may be the owner's own. */
export type StoredTask = AgendaTask & { ownerEdited: boolean };
export const toAgendaTask = (r: TaskRow): StoredTask => ({
  id: r.id, source: r.source, kind: r.kind, title: r.title, startsAt: r.startsAt, endsAt: r.endsAt, dueAt: r.dueAt, dueTime: r.dueTime, place: r.place,
  notes: r.notes, summary: r.summary, alertMode: r.alertMode, status: r.status, urgency: r.urgency, sender: r.sender, needsCheck: !!r.needsCheck, change: r.change, ownerEdited: !!r.ownerEdited,
});

/** Open items, and appointments done on or after `from` (the grey window). Dismissed items never. */
export async function agendaTasks(db: Db, from: string): Promise<StoredTask[]> {
  const rows = await db.select().from(tasks)
    .where(or(eq(tasks.status, 'open'), and(eq(tasks.status, 'done'), eq(tasks.kind, 'appointment'), gte(day, from))));
  return rows.map(toAgendaTask);
}

/** Cost and admin calendar events that no provision covers: reminders. */
export async function calendarReminders(db: Db): Promise<ReminderEvent[]> {
  return db.select({ id: calendarEvents.id, label: calendarEvents.label, month: calendarEvents.month, day: calendarEvents.day, typicalAmountCents: calendarEvents.typicalAmountCents }).from(calendarEvents)
    .where(and(isNull(calendarEvents.provisionId), inArray(calendarEvents.kind, ['cost', 'admin'])));
}

/** How many items Past lists (the same predicate as the list: pastWhere in tasks.ts). */
export async function agendaPastCount(db: Db, today: string): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(tasks).where(pastWhere(today));
  return r.n;
}
