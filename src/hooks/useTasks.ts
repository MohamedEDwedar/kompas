// Mail triage (spec §4.4, §5): the "Te doen" items. The drawer's badge counts the open ones; the screen groups them
// by day; the task sheet marks one done, not relevant, or answers its "Klopt dit?". The demo shows the prototype's
// made-up items (src/data/demo/tasks.ts).
import { useMemo } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getDb, type Db } from '@/data/db';
import { addManualTask, closePastAppointments, countOpenTasks, countTasks, listDoneTasks, listTasks, setTaskFeedback, setTaskStatus, taskMailLinks, updateTask, type DoneCursor, type TaskMailLink, type TaskRow } from '@/data/repos/tasks';
import { DEMO_TASKS } from '@/data/demo/tasks';
import { dropTaskAlerts } from '@/services/alerts/tasks';
import { requestReschedule } from '@/services/notifications/Scheduler';
import { displayNameFor } from '@/integrations/mail/senders';
import { taskDay, taskDue, taskMeta, taskOn, taskTitle, taskWhen } from '@/i18n/compose';
import { useClock } from '@/lib/clock';
import { addDays, amsterdamDay, formatDay, rawDayMonth } from '@/lib/dates';
import { useSession, type Lang } from '@/state/session';
import { invalidate, qk } from './queryKeys';
import { shareView, type Marker, type ShareView } from '@/sharing/markers';
import { markerView, type MarkerView } from '@/sharing/markerView';
import { DEMO_SHARED_TASKS } from '@/data/demo/shared';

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
  /** Sharing: who added or changed a to-do the owner typed; `priv` stays on this phone; `mailOnly`: a to-do from mail, which never travels. */
  marker?: MarkerView; priv?: boolean; mailOnly?: boolean;
  /** True for a to-do the owner typed (the only kind with a sharing sheet). */
  manual?: boolean;
}
/** `done`: the newest done items (a page, useDoneTasks has the rest); `doneCount`: all of them, for "Gedaan (n)". */
export interface TaskLists { groups: { key: TaskGroupKey; rows: TaskView[] }[]; done: TaskView[]; doneCount: number; /** To-dos are shared with a household: the screen offers the typed to-do and says what stays on the phone. */ sharing?: boolean }
/** What the lists are built from: the task row plus the mail it came from. */
export type TaskSource = Pick<TaskRow, 'id' | 'kind' | 'title' | 'summary' | 'sender' | 'startsAt' | 'endsAt' | 'dueAt' | 'place' | 'urgency' | 'needsCheck' | 'change'> & { mail: TaskMailLink | null; manual?: boolean; marker?: Marker; mailOnly?: boolean };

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

export function taskView(t: TaskSource, today: string, lang: Lang, now: Date = new Date()): TaskView {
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
    ...(markerView(t.marker, now, lang) ? { marker: markerView(t.marker, now, lang)! } : {}),
    ...(t.marker?.private ? { priv: true } : {}),
    ...(t.mailOnly ? { mailOnly: true } : {}),
    ...(t.manual ? { manual: true } : {}),
  };
}

/** The screen's groups (in order, empty ones left out) and the done items, for `now` in Amsterdam time. */
export function taskLists(open: TaskSource[], done: TaskSource[], now: Date, lang: Lang, doneCount = done.length, sharing = false): TaskLists {
  const today = amsterdamDay(now);
  const groups = GROUP_ORDER
    .map((key) => ({ key, rows: open.filter((t) => taskGroup(t, today) === key).sort(byWhen).map((t) => taskView(t, today, lang, now)) }))
    .filter((g) => g.rows.length > 0);
  return { groups, done: done.map((t) => taskView(t, today, lang, now)), doneCount, ...(sharing ? { sharing } : {}) };
}

/** Review B6: an appointment whose Amsterdam day has passed is done (it shows under Gedaan) and loses its pending
 *  reminders. */
export async function closePastTasks(db: Db, now: Date): Promise<void> {
  for (const id of await closePastAppointments(db, amsterdamDay(now), now)) await dropTaskAlerts(db, id, now);
}

// Performance A: reading the list or the badge closed past appointments with a write every time; now once per
// Amsterdam day per database (the first read of the day), which is all the rule needs.
const closedOn = new WeakMap<Db, string>();
export async function closePastTasksDaily(db: Db, now: Date): Promise<void> {
  const day = amsterdamDay(now);
  if (closedOn.get(db) === day) return;
  closedOn.set(db, day);
  await closePastTasks(db, now);
}

const withMailOf = (links: Map<number, TaskMailLink>) => (t: TaskRow): TaskSource => ({ ...t, mail: links.get(t.id) ?? null, manual: t.source === 'manual' });

/** Sharing: the markers of the to-dos the owner typed, and "only on this phone" on those from mail while to-dos are shared (one view for the screen). */
const withShare = (v: ShareView) => (r: TaskSource): TaskSource => (!v.others ? r : r.manual ? { ...r, marker: v.marks.get(r.id) } : { ...r, mailOnly: true });

/** The open items, the first page of done ones and how many are done. */
export async function loadTaskSources(db: Db, now: Date = new Date()): Promise<{ open: TaskSource[]; done: TaskSource[]; doneCount: number; sharing: boolean }> {
  await closePastTasksDaily(db, now);
  const [open, done, doneCount] = await Promise.all([listTasks(db, 'open'), listDoneTasks(db, null), countTasks(db, 'done')]);
  const links = await taskMailLinks(db, [...open, ...done.rows].map((t) => t.id));
  const all = [...open, ...done.rows].map(withMailOf(links));
  const view = await shareView(db, 'task', all.filter((r) => r.manual).map((r) => r.id));
  const mine = all.map(withShare(view));
  return { open: mine.slice(0, open.length), done: mine.slice(open.length), doneCount, sharing: !!view.others };
}

export function useTasks(): TaskLists | undefined {
  const demo = useSession((s) => s.demo);
  const lang = useSession((s) => s.lang);
  const now = useClock();
  // The rows are translated below, per render pass of the data, so the key needs no language; the digits choice
  // re-translates them too (the memo's `digits`), with no refetch.
  const digits = useSession((s) => s.digits);
  const state = useSession((s) => s.state);
  const q = useQuery({ queryKey: [qk.tasks, demo], enabled: !demo, queryFn: () => loadTaskSources(getDb()) });
  const src: { open: TaskSource[]; done: TaskSource[]; doneCount?: number; sharing?: boolean } | undefined = demo ? (state === 'shared' ? DEMO_SHARED_TASKS : DEMO_TASKS) : q.data;
  // Regrouped when the Amsterdam day changes, not on every render.
  const today = amsterdamDay(now);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const lists = useMemo(() => (src ? taskLists(src.open, src.done, now, lang, src.doneCount ?? src.done.length, src.sharing) : undefined), [src, today, lang, digits]);
  // The shared frame lists its two rows in one group ("This week"), whatever their dates.
  return useMemo(() => (demo && state === 'shared' && lists ? { ...lists, sharing: true, groups: [{ key: 'week' as const, rows: lists.groups.flatMap((g) => g.rows) }] } : lists), [lists, demo, state]);
}

/** The done items, a page (50) at a time, for the open "Gedaan" group; the demo's two. */
export function useDoneTasks(enabled: boolean): { data: TaskView[] | undefined; fetchNextPage: () => void } {
  const demo = useSession((s) => s.demo);
  const lang = useSession((s) => s.lang);
  const now = useClock();
  const digits = useSession((s) => s.digits);
  const q = useInfiniteQuery({
    queryKey: [qk.tasksDone, demo],
    enabled: enabled && !demo,
    initialPageParam: null as DoneCursor | null,
    queryFn: async ({ pageParam }) => {
      const db = getDb();
      const page = await listDoneTasks(db, pageParam);
      const links = await taskMailLinks(db, page.rows.map((t) => t.id));
      const rows = page.rows.map(withMailOf(links));
      return { rows: rows.map(withShare(await shareView(db, 'task', rows.filter((r) => r.manual).map((r) => r.id)))), next: page.next };
    },
    getNextPageParam: (last: { next: DoneCursor | null }) => last.next ?? undefined,
  });
  const today = amsterdamDay(now);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const data = useMemo(() => (demo ? DEMO_TASKS.done : q.data?.pages.flatMap((p) => p.rows))?.map((t) => taskView(t, today, lang, now)), [demo, q.data, today, lang, digits]);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = q;
  const more = useMemo(() => () => { if (hasNextPage && !isFetchingNextPage) void fetchNextPage(); }, [hasNextPage, isFetchingNextPage, fetchNextPage]);
  return { data, fetchNextPage: more };
}

export function useOpenTaskCount(): number {
  const demo = useSession((s) => s.demo);
  const q = useQuery({ queryKey: [qk.tasksOpenCount], enabled: !demo, queryFn: async () => {
    const db = getDb();
    await closePastTasksDaily(db, new Date());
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
      void invalidate(client, 'taskAction');
    },
  });
}

/** The owner types a to-do: an undated action, shared when to-dos are (addManualTask records it). */
export function useAddTask() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (title: string) => addManualTask(getDb(), { kind: 'action', title }, new Date()),
    onSuccess: () => invalidate(client, 'taskAdd'),
  });
}
