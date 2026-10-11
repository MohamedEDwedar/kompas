import type { Db } from '@/data/db';
import { and, eq, gte, isNotNull, lt, or } from 'drizzle-orm';
import { dropPendingAlerts, localStamp, raiseAlert } from '@/data/repos/alerts';
import { getTask, type TaskRow } from '@/data/repos/tasks';
import { alerts, tasks } from '@/data/schema';
import { alertAtFor } from '@/engine/agenda';
import { addDays } from '@/lib/dateMath';
import { amsterdamInstant, amsterdamStamp } from '@/lib/dates';
import type { AlertPayload } from './types';

// Mail triage (spec §4.5): the alerts of one "Te doen" item. The mail step calls onTaskSaved for every task it
// creates or changes (runMailStep's onTask hook, wired in appSync.ts); closeTask (useTasks) and useAgendaWrites call
// dropTaskAlerts / alertsForTask when the owner ticks, removes or edits an item.
//   task_urgent       an action at urgency 3 (`today`), or an appointment starting within 48 h. Inbox message and
//                     notification, once per task (raiseAlert dedupes on every key ever stored): scheduled a minute
//                     ahead in Amsterdam wall-clock time, because the scheduler only takes future times and applies quiet
//                     hours to them; its inbox row shows at once all the same (INBOX_AT_ONCE, repos/alerts.ts).
//   appointment_soon  18:00 Amsterdam time the evening before the appointment's day (also one known by its day only,
//                     stored as due_at; it counts as starting at 00:00 for the 48 h); dropped while still pending
//                     when the item is done, dismissed, cancelled or moved (a move gets the new day's reminder).
//   agenda_alert      (Agenda) the instant alertAtFor gives, for a typed item or a mail item the owner chose an alert for; it
//                     replaces appointment_soon for that item. reconcileAgendaAlerts (a sync step) keeps the alerts equal
//                     to what the open tasks call for, whoever changed them (the Agenda, a household member, a restore).
// tasks.starts_at is Amsterdam wall-clock time, like scheduled_for; the 48 h are real hours across a DST change.

const URGENT_WITHIN_MS = 48 * 3_600_000;
const REMINDER_AT = '18:00';

const URGENT_DELAY_MS = 60_000;
const urgentNow = (now: Date) => `${amsterdamStamp(new Date(now.getTime() + URGENT_DELAY_MS))}:00`;

/** An appointment known by its day only (review B5): mail gave a day, no time; stored as due_at. */
const onlyDay = (t: TaskRow) => (t.kind === 'appointment' && !t.startsAt && t.dueAt ? t.dueAt : null);

const payloadOf = (t: TaskRow): AlertPayload => ({ taskId: t.id, title: t.title, sender: t.sender, startsAt: t.startsAt, dueAt: t.dueAt, kind: t.kind });

/** Removes the task's reminders that have not been shown yet. */
export async function dropTaskAlerts(db: Db, taskId: number, now: Date): Promise<void> {
  await dropPendingAlerts(db, `appointment_soon:${taskId}:`, now);
  await dropPendingAlerts(db, `agenda_alert:${taskId}:`, now);
}

/** Raises what the task calls for now, after dropping a reminder that no longer fits it. */
export async function alertsForTask(db: Db, task: TaskRow, now: Date): Promise<void> {
  await dropTaskAlerts(db, task.id, now);
  if (task.status !== 'open' || task.change === 'cancelled') return;
  const route = `/agenda?item=${task.id}`; // a tap opens the item itself (the to-dos filter would hide an appointment)
  const payload = payloadOf(task);

  // Agenda alert: a typed item always, a mail item once the owner picked an alert; it replaces appointment_soon.
  if (task.source === 'manual' || task.alertMode !== null) {
    const at = alertAtFor(task);
    if (at && at > amsterdamStamp(now)) {
      await raiseAlert(db, {
        kind: 'agenda_alert', dedupeKey: `agenda_alert:${task.id}:${at}`, severity: 'info',
        payload: { ...payload, dueTime: task.dueTime, place: task.place }, scheduleAt: `${at}:00`, route,
      }, now);
    }
    return;
  }

  if (task.kind === 'action') {
    if (task.urgency >= 3) await raiseAlert(db, { kind: 'task_urgent', dedupeKey: `task_urgent:${task.id}`, severity: 'warn', payload, scheduleAt: urgentNow(now), route }, now);
    return;
  }
  const dayOnly = onlyDay(task);
  if (!task.startsAt && !dayOnly) return;
  // A day-only appointment starts at that day's 00:00 and is past once the day is over.
  const day = task.startsAt?.slice(0, 10) ?? dayOnly!;
  const untilStart = amsterdamInstant(task.startsAt ?? `${day}T00:00`).getTime() - now.getTime();
  const over = task.startsAt ? untilStart <= 0 : amsterdamInstant(`${addDays(day, 1)}T00:00`).getTime() <= now.getTime();
  if (over) return;
  if (untilStart <= URGENT_WITHIN_MS) await raiseAlert(db, { kind: 'task_urgent', dedupeKey: `task_urgent:${task.id}`, severity: 'warn', payload, scheduleAt: urgentNow(now), route }, now);

  const remindAt = `${addDays(day, -1)}T${REMINDER_AT}`;
  if (remindAt <= amsterdamStamp(now)) return; // found after the evening before: task_urgent has said it
  await raiseAlert(db, { kind: 'appointment_soon', dedupeKey: `appointment_soon:${task.id}:${day}`, severity: 'info', payload, scheduleAt: `${remindAt}:00`, route }, now);
}

/** The mail step's onTask hook: re-reads the task (created, moved or cancelled) and re-evaluates its alerts. */
export async function onTaskSaved(db: Db, taskId: number, now: Date): Promise<void> {
  const task = await getTask(db, taskId);
  if (task) await alertsForTask(db, task, now);
}

/**
 * Sync step: agenda_alert equals what the open tasks call for. A task that arrived without its alert (from a household
 * member, a restore, an edit on another phone) gets it; a pending alert whose item moved, was finished or removed is dropped
 * and the item's own alerts re-evaluated. A row never advertises an alert that is not scheduled. Returns how many tasks it fixed.
 */
export async function reconcileAgendaAlerts(db: Db, now: Date): Promise<number> {
  const stamp = amsterdamStamp(now);
  const open = await db.select().from(tasks).where(and(eq(tasks.status, 'open'), or(eq(tasks.source, 'manual'), isNotNull(tasks.alertMode))));
  // Read through the unique dedupe_key index (the range is `like 'agenda_alert:%'`, which SQLite's default LIKE cannot index) and
  // only rows from the last day: an older one cannot be wanted (`at <= stamp` is skipped) nor pending.
  const have = await db.select({ key: alerts.dedupeKey, at: alerts.scheduledFor, seen: alerts.acknowledgedAt }).from(alerts)
    .where(and(gte(alerts.dedupeKey, 'agenda_alert:'), lt(alerts.dedupeKey, 'agenda_alert;'), gte(alerts.scheduledFor, localStamp(new Date(now.getTime() - 86_400_000)))));
  const haveKeys = new Set(have.map((a) => a.key));
  const wanted = new Set<string>();
  const fix = new Set<number>();
  for (const t of open) {
    const at = t.change === 'cancelled' ? null : alertAtFor(t);
    if (!at || at <= stamp) continue;
    const key = `agenda_alert:${t.id}:${at}`;
    wanted.add(key);
    if (!haveKeys.has(key)) fix.add(t.id);
  }
  const pendingFrom = localStamp(now); // what dropPendingAlerts treats as not yet shown
  for (const a of have) if (!wanted.has(a.key) && !a.seen && a.at && a.at >= pendingFrom) fix.add(Number(a.key.split(':')[1]));
  for (const id of fix) {
    const t = await getTask(db, id);
    if (t) await alertsForTask(db, t, now);
    else await dropTaskAlerts(db, id, now);
  }
  return fix.size;
}
