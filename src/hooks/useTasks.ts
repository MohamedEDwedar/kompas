// Mail triage (spec §4.4, §5): closing a task, the "Klopt dit?" answer and the daily close of past appointments. The
// Agenda owns the lists; its detail sheet marks an item done, not relevant, or answers the check through useTaskAction.
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { getDb, type Db } from '@/data/db';
import { CHECK_GUESS, closePastAppointments, getTask, removeDouble, setTaskFeedback, setTaskStatus, undoGuess, updateTask, type TaskMailLink, type TaskRow } from '@/data/repos/tasks';
import { dropTaskAlerts, onTaskSaved } from '@/services/alerts/tasks';
import { requestReschedule } from '@/services/notifications/Scheduler';
import { mailProviderOf } from '@/integrations/mail/registry';
import { amsterdamDay } from '@/lib/dates';
import { invalidate } from './queryKeys';
import type { Marker } from '@/sharing/markers';

/** What the demo's shared rows are typed as: the task row plus the mail it came from. */
export type TaskSource = Pick<TaskRow, 'id' | 'kind' | 'title' | 'summary' | 'sender' | 'startsAt' | 'endsAt' | 'dueAt' | 'place' | 'urgency' | 'needsCheck' | 'change'> & { mail: TaskMailLink | null; manual?: boolean; marker?: Marker; mailOnly?: boolean };

/** "Open e-mail" (review B8): the provider's own link for the message (its descriptor); null for a provider the registry lacks. */
export function mailUrl(provider: TaskMailLink['provider'], messageId: string, address?: string | null, kind?: TaskMailLink['kind']): string | null {
  return mailProviderOf(provider)?.descriptor.openMessageUrl({ address: address ?? null, messageId, accountKind: kind }) ?? null;
}

/** Review B6: an appointment whose Amsterdam day has passed is done (it shows under Gedaan) and loses its pending
 *  reminders. */
export async function closePastTasks(db: Db, now: Date): Promise<void> {
  for (const id of await closePastAppointments(db, amsterdamDay(now), now)) await dropTaskAlerts(db, id, now);
}

// Performance A: reading the list or the badge closed past appointments with a write every time; now once per
// Amsterdam day per database (the first read of the day), which is all the rule needs.
// The day is marked only after the work succeeded (a locked database retries on the next read), and a second caller
// waits for the one in flight instead of reading the list before anything is closed.
const closedOn = new WeakMap<Db, string>();
const closing = new WeakMap<Db, Promise<void>>();
export async function closePastTasksDaily(db: Db, now: Date): Promise<void> {
  const day = amsterdamDay(now);
  if (closedOn.get(db) === day) return;
  let run = closing.get(db);
  if (!run) {
    run = closePastTasks(db, now).then(() => { closedOn.set(db, day); }).finally(() => closing.delete(db));
    closing.set(db, run);
  }
  await run;
}

/** Done or not relevant: the item leaves the list and its pending reminder goes with it. */
export async function closeTask(db: Db, id: number, status: 'done' | 'dismissed', now: Date): Promise<void> {
  await setTaskStatus(db, id, status, now);
  await dropTaskAlerts(db, id, now);
}

/**
 * "Klopt dit?": the answer is kept as feedback. Ja clears the flag, and after a doubtful move removes the double a later mail
 * made of the same appointment. Nee undoes a doubtful change (one item stays at the start it goes back to), else dismisses the item.
 */
export async function answerTaskCheck(db: Db, id: number, right: boolean, now: Date): Promise<void> {
  await setTaskFeedback(db, id, right ? 'right' : 'wrong');
  const task = await getTask(db, id);
  if (right) {
    await updateTask(db, id, { needsCheck: 0 });
    const double = task?.needsCheck ? await removeDouble(db, task, now) : null;
    if (double === null) return;
    await dropTaskAlerts(db, double, now);
    return onTaskSaved(db, id, now); // one appointment, one reminder
  }
  if (task?.needsCheck !== CHECK_GUESS) return closeTask(db, id, 'dismissed', now);
  await undoGuess(db, task, now);
  const back = await getTask(db, id);
  const double = back && !back.ownerEdited ? await removeDouble(db, back, now) : null; // a later mail may have put it there meanwhile
  if (double !== null) await dropTaskAlerts(db, double, now);
  await onTaskSaved(db, id, now); // the reminder follows the restored item
}

export type TaskAction = { id: number; close: 'done' | 'dismissed' } | { id: number; answer: boolean };

export function useTaskAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (a: TaskAction) => {
      const db = getDb();
      if ('close' in a) await closeTask(db, a.id, a.close, new Date());
      else await answerTaskCheck(db, a.id, a.answer, new Date());
    },
    onSuccess: () => {
      requestReschedule(getDb);
      void invalidate(client, 'taskAction');
    },
  });
}
