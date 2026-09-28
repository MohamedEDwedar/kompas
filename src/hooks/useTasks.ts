// Mail triage (spec §4.4, §5): the "Te doen" items. The drawer's badge counts the open ones; the screen groups them
// by day; the task sheet marks one done, not relevant, or answers its "Klopt dit?". The demo shows the prototype's
// made-up items (src/data/demo/tasks.ts).
import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getDb, type Db } from '@/data/db';
import { closePastAppointments, countOpenTasks, listTasks, setTaskFeedback, setTaskStatus, taskMailLinks, updateTask, type TaskMailLink, type TaskRow } from '@/data/repos/tasks';
import { DEMO_TASKS } from '@/data/demo/tasks';
import { dropTaskAlerts } from '@/services/alerts/tasks';
import { requestReschedule } from '@/services/notifications/Scheduler';
import { displayNameFor } from '@/integrations/mail/senders';
import { taskDay, taskDue, taskMeta, taskOn, taskTitle, taskWhen } from '@/i18n/compose';
import { useClock } from '@/lib/clock';
import { addDays, amsterdamDay, formatDay, rawDayMonth } from '@/lib/dates';
import { useSession, type Lang } from '@/state/session';
import { FORMATTED } from '@/lib/queryMeta';

export type TaskChip = 'urgent' | 'check' | 'changed' | 'cancelled';
export type TaskGroupKey = 'today' | 'week' | 'later' | 'nodate';
/** One item as the screen and the sheet show it, in the app's language. */
export interface TaskView {
  id: number;
  kind: 'appointment' | 'action';
  title: string;
  /** "Tandarts · morgen 10:30 · Tandartspraktijk Centrum" */
  meta: string;
  chips: TaskChip[];
  /** The message in Gmail or Outlook on the web; null when the task has no mail any more. */
  openUrl: string | null;
  summary: string | null;
  /** The sender's name, as read from the address. */
  from: string;
  /** "morgen 10:30 – 11:00" (the start, and the end when known). */
  when: string | null;
  /** An action's last day, "17 sep". */
  due: string | null;
  place: string | null;
  needsCheck: boolean;
}
export interface TaskLists { groups: { key: TaskGroupKey; rows: TaskView[] }[]; done: TaskView[] }
/** What the lists are built from: the task row plus the mail it came from. */
export type TaskSource = Pick<TaskRow, 'id' | 'kind' | 'title' | 'summary' | 'sender' | 'startsAt' | 'endsAt' | 'dueAt' | 'place' | 'urgency' | 'needsCheck' | 'change'> & { mail: TaskMailLink | null };

const GROUP_ORDER: TaskGroupKey[] = ['today', 'week', 'later', 'nodate'];
const WEEK_DAYS = 6;

/** Microsoft's consumer domains (Outlook.com); any other address on Graph is a work or school account. */
const CONSUMER_MS = /@(outlook|hotmail|live|msn|passport|windowslive)\.[a-z.]+$/i;

/**
 * "Open e-mail" (review B8): Gmail in the mailbox the mail is in (`authuser`, not whichever account is /u/0); a
 * personal Microsoft account on outlook.live.com; a work or school one on Outlook on the web's deeplink (it cannot
 * open outlook.live.com). The kind comes from the sign-in (`kind`); a mailbox connected before that was stored falls
 * back to its address's domain. Without the mailbox's address, the old links.
 */
export function mailUrl(provider: TaskMailLink['provider'], messageId: string, address?: string | null, kind?: TaskMailLink['kind']): string {
  if (provider === 'gmail_api') return address ? `https://mail.google.com/mail/?authuser=${encodeURIComponent(address)}#all/${messageId}` : `https://mail.google.com/mail/u/0/#all/${messageId}`;
  const id = encodeURIComponent(messageId);
  const work = kind ? kind === 'work' : !!address && !CONSUMER_MS.test(address);
  return work ? `https://outlook.office.com/mail/deeplink/read/${id}` : `https://outlook.live.com/mail/0/inbox/id/${id}`;
}

// startsAt ('YYYY-MM-DDTHH:mm') and dueAt ('YYYY-MM-DD') are Amsterdam dates already; `today` is the Amsterdam day.
const dayOf = (t: TaskSource) => (t.startsAt ?? t.dueAt)?.slice(0, 10) ?? null;

/** Vandaag & urgent: today or earlier, or urgency 3; Deze week: the next six days; Later. Undated: by urgency. */
export function taskGroup(t: TaskSource, today: string): TaskGroupKey {
  if (t.urgency >= 3) return 'today';
  const day = dayOf(t);
  if (!day) return t.urgency === 2 ? 'week' : 'nodate';
  if (day <= today) return 'today';
  return day <= addDays(today, WEEK_DAYS) ? 'week' : 'later';
}

// Dated first, by start or due time; then undated, most urgent first.
function byWhen(a: TaskSource, b: TaskSource): number {
  const wa = a.startsAt ?? a.dueAt, wb = b.startsAt ?? b.dueAt;
  if (!wa !== !wb) return wa ? -1 : 1;
  if (wa && wb && wa !== wb) return wa < wb ? -1 : 1;
  return b.urgency - a.urgency || a.id - b.id;
}

const dayWord = (day: string, today: string) => (day === today ? 'today' : day === addDays(today, 1) ? 'tomorrow' : rawDayMonth(day));

export function taskView(t: TaskSource, today: string, lang: Lang): TaskView {
  const from = displayNameFor(t.sender);
  const day = t.startsAt?.slice(0, 10);
  const start = t.startsAt?.slice(11, 16);
  const range = start && t.endsAt ? `${start} – ${t.endsAt.slice(11, 16)}` : start;
  const chips: TaskChip[] = [];
  if (t.urgency >= 3) chips.push('urgent');
  if (t.needsCheck) chips.push('check');
  if (t.change) chips.push(t.change);
  // An appointment known by its day only (review B5): "on 14 Oct", not an action's "by 14 Oct".
  const onlyDay = t.kind === 'appointment' && !day && t.dueAt ? dayWord(t.dueAt, today) : null;
  const dateMeta = day && start ? taskWhen(dayWord(day, today), start, lang) : onlyDay ? taskOn(onlyDay, lang) : t.dueAt ? taskDue(rawDayMonth(t.dueAt), lang) : null;
  return {
    id: t.id,
    kind: t.kind,
    title: taskTitle(t.title, from, lang),
    meta: taskMeta([from, dateMeta, t.place]),
    chips,
    openUrl: t.mail ? mailUrl(t.mail.provider, t.mail.messageId, t.mail.address, t.mail.kind) : null,
    summary: t.summary,
    from,
    when: day && range ? taskWhen(dayWord(day, today), range, lang) : onlyDay ? taskDay(onlyDay, lang) : null,
    due: t.dueAt && !onlyDay ? formatDay(t.dueAt, lang) : null,
    place: t.place,
    needsCheck: !!t.needsCheck,
  };
}

/** The screen's groups (in order, empty ones left out) and the done items, for `now` in Amsterdam time. */
export function taskLists(open: TaskSource[], done: TaskSource[], now: Date, lang: Lang): TaskLists {
  const today = amsterdamDay(now);
  const groups = GROUP_ORDER
    .map((key) => ({ key, rows: open.filter((t) => taskGroup(t, today) === key).sort(byWhen).map((t) => taskView(t, today, lang)) }))
    .filter((g) => g.rows.length > 0);
  return { groups, done: done.map((t) => taskView(t, today, lang)) };
}

/** Review B6: an appointment whose Amsterdam day has passed is done (it shows under Gedaan) and loses its pending
 *  reminders; run whenever the list or the badge is read. */
export async function closePastTasks(db: Db, now: Date): Promise<void> {
  for (const id of await closePastAppointments(db, amsterdamDay(now), now)) await dropTaskAlerts(db, id, now);
}

export async function loadTaskSources(db: Db, now: Date = new Date()): Promise<{ open: TaskSource[]; done: TaskSource[] }> {
  await closePastTasks(db, now);
  const [open, done] = await Promise.all([listTasks(db, 'open'), listTasks(db, 'done')]);
  const links = await taskMailLinks(db, [...open, ...done].map((t) => t.id));
  const withMail = (t: TaskRow): TaskSource => ({ ...t, mail: links.get(t.id) ?? null });
  return { open: open.map(withMail), done: done.map(withMail) };
}

export function useTasks(): TaskLists | undefined {
  const demo = useSession((s) => s.demo);
  const lang = useSession((s) => s.lang);
  const now = useClock();
  const q = useQuery({ queryKey: ['tasks', demo, lang], meta: FORMATTED, enabled: !demo, queryFn: () => loadTaskSources(getDb()) });
  const src = demo ? DEMO_TASKS : q.data;
  // Regrouped when the Amsterdam day changes, not on every render.
  const today = amsterdamDay(now);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => (src ? taskLists(src.open, src.done, now, lang) : undefined), [src, today, lang]);
}

export function useOpenTaskCount(): number {
  const demo = useSession((s) => s.demo);
  const q = useQuery({ queryKey: ['tasks-open-count'], enabled: !demo, queryFn: async () => {
    const db = getDb();
    await closePastTasks(db, new Date());
    return countOpenTasks(db);
  } });
  return demo ? DEMO_TASKS.open.length : q.data ?? 0;
}

/** Done or not relevant: the item leaves the list and its pending reminder goes with it. */
export async function closeTask(db: Db, id: number, status: 'done' | 'dismissed', now: Date): Promise<void> {
  await setTaskStatus(db, id, status, now);
  await dropTaskAlerts(db, id, now);
}

/** "Klopt dit?": the answer is kept as feedback; Nee dismisses the item, Ja clears the flag. */
export async function answerTaskCheck(db: Db, id: number, right: boolean, now: Date): Promise<void> {
  await setTaskFeedback(db, id, right ? 'right' : 'wrong');
  if (right) await updateTask(db, id, { needsCheck: 0 });
  else await closeTask(db, id, 'dismissed', now);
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
      for (const key of [['tasks'], ['tasks-open-count'], ['alerts'], ['inbox'], ['inboxUnread']]) void client.invalidateQueries({ queryKey: key });
    },
  });
}
