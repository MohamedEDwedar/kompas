import { and, eq, gte, inArray, isNull, lt, ne, notInArray, or, sql } from 'drizzle-orm';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import type { Db } from '../db';
import { calendarEvents, commitments, provisions, tasks } from '../schema';
import type { TaskRow } from './tasks';
import type { AgendaTask } from '@/engine/agenda';
import type { YearlyInput } from '@/engine/agendaPayments';

// Agenda reads (spec §4). One statement per source; the engine does the dating. Outstanding items come from loadInstalmentFacts (liabilities.ts).
const day = sql<string | null>`coalesce(substr(${tasks.startsAt}, 1, 10), ${tasks.dueAt})`;

export const toAgendaTask = (r: TaskRow): AgendaTask => ({
  id: r.id, source: r.source, kind: r.kind, title: r.title, startsAt: r.startsAt, endsAt: r.endsAt, dueAt: r.dueAt, dueTime: r.dueTime, place: r.place,
  notes: r.notes, summary: r.summary, alertMode: r.alertMode, status: r.status, urgency: r.urgency, sender: r.sender, needsCheck: !!r.needsCheck, change: r.change,
});

/** Open items, and appointments done on or after `from` (the grey window). Dismissed items never. */
export async function agendaTasks(db: Db, from: string): Promise<AgendaTask[]> {
  const rows = await db.select().from(tasks)
    .where(or(eq(tasks.status, 'open'), and(eq(tasks.status, 'done'), eq(tasks.kind, 'appointment'), gte(day, from))));
  return rows.map(toAgendaTask);
}

/** The contract end date and notice period of every active, confirmed fixed cost that has an end date. */
export async function activeCommitmentContracts(db: Db): Promise<Map<number, { endDate: string | null; noticeDays: number | null }>> {
  const rows = await db.select({ id: commitments.id, endDate: commitments.endDate, noticeDays: commitments.noticeDays }).from(commitments)
    .where(and(eq(commitments.active, 1), eq(commitments.confirmed, 1), sql`${commitments.endDate} is not null`));
  return new Map(rows.map((r) => [r.id, { endDate: r.endDate, noticeDays: r.noticeDays }]));
}

/** Provisions with a next due date (not income potjes) and cost or admin calendar events that no provision covers. */
export async function yearlyCostRows(db: Db): Promise<YearlyInput> {
  const p = await db.select({ id: provisions.id, label: provisions.label, nextDue: provisions.nextDue, annualAmountCents: provisions.annualAmountCents }).from(provisions)
    .where(and(eq(provisions.active, 1), notInArray(provisions.kind, [CATEGORY_KEY.income])));
  const e = await db.select({ id: calendarEvents.id, label: calendarEvents.label, month: calendarEvents.month, day: calendarEvents.day, typicalAmountCents: calendarEvents.typicalAmountCents }).from(calendarEvents)
    .where(and(isNull(calendarEvents.provisionId), inArray(calendarEvents.kind, ['cost', 'admin'])));
  return { provisions: p, events: e };
}

/** What Past lists: done to-dos and every appointment before `today`. Dismissed never. */
export async function agendaPastCount(db: Db, today: string): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(tasks)
    .where(and(ne(tasks.status, 'dismissed'), or(and(eq(tasks.kind, 'action'), eq(tasks.status, 'done')), and(eq(tasks.kind, 'appointment'), lt(day, today)))));
  return r.n;
}
