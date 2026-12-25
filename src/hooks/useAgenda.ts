import { useMemo } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { getDb, type Db } from '@/data/db';
import { DEMO_COMING_UP, DEMO_PAST, DEMO_AGENDA, DEMO_AGENDA_DAY, demoTexts, oneWeekGroup } from '@/data/demo/agenda';
import { toAgendaTask, type StoredTask } from '@/data/repos/agenda';
import { addManualTask, deleteTask, editTask, getTask, listDoneTasks, setTaskStatus, taskMailLinks, type DoneCursor, type ManualTaskInput } from '@/data/repos/tasks';
import { buildAgenda, nextItems, type AgendaFilter, type AgendaTask } from '@/engine/agenda';
import { getClock, useClock } from '@/lib/clock';
import { amsterdamDay, amsterdamStamp } from '@/lib/dates';
import { FORMATTED } from '@/lib/queryMeta';
import { loadAgenda } from '@/services/agenda/load';
import { alertsForTask, dropTaskAlerts } from '@/services/alerts/tasks';
import { requestReschedule } from '@/services/notifications/Scheduler';
import { shareView } from '@/sharing/markers';
import { readAgendaTexts, type AgendaTexts } from '@/services/translate/agendaText';
import type { ReadItem } from '@/services/translate/read';
import { useSession, type Lang } from '@/state/session';
import { buildAgendaSections, comingUpRowOf, pastRowOf, shownTask, type AgendaRow, type AgendaSection, type ComingUpRow } from './agendaRows';
import { invalidate, qk } from './queryKeys';
import { closePastTasksDaily, mailUrl } from './useTasks';

export interface AgendaData {
  sections: AgendaSection[]; empty: boolean; pastCount: number; sharing: boolean;
  /** The titles that can still be translated: for the page that shows them (useTranslateMissing). */
  missing?: ReadItem[];
}

/** The tasks with the titles the app shows for them, and what of those has no translation yet. */
async function inLanguage(db: Db, tasks: StoredTask[], lang: Lang): Promise<{ tasks: StoredTask[]; missing: ReadItem[] }> {
  const { texts, missing } = await readAgendaTexts(db, tasks, lang, { summary: false });
  return { tasks: tasks.map((k) => shownTask(k, texts.get(k.id))), missing };
}

/** The Agenda's one read. Today's Coming up is made from it too, so there is one cached list and the two cannot differ. */
const agendaQuery = (demo: boolean, day: string, lang: Lang) => ({
  // No filter in the key: the filter is applied over the one loaded list, so switching it refetches nothing.
  queryKey: [qk.agenda, demo, lang, day], meta: FORMATTED,
  enabled: !demo,
  queryFn: async () => {
    const db = getDb();
    const now = new Date();
    await closePastTasksDaily(db, now);
    const src = await loadAgenda(db, now);
    const view = await shareView(db, 'task', src.tasks.filter((k) => k.source === 'manual').map((k) => k.id));
    return { ...src, ...await inLanguage(db, src.tasks, lang), marks: view.marks, sharing: !!view.others };
  },
});

export function useAgenda(filter: AgendaFilter): AgendaData | undefined {
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const lang = useSession((s) => s.lang);
  const digits = useSession((s) => s.digits);
  const now = useClock();
  const minute = Math.floor(now.getTime() / 60_000); // `now` is a fresh Date every render; markers need minute precision only
  // The demo Agenda is dated on the prototype frames' own day, not on the demo clock's.
  const today = demo ? DEMO_AGENDA_DAY : amsterdamDay(now);
  const demoSrc = useMemo(() => { const d = demo ? DEMO_AGENDA(state) : null; return d && { ...d, tasks: d.tasks.map((k) => shownTask(k, demoTexts(k, lang))) }; }, [demo, state, lang]);
  const q = useQuery(agendaQuery(demo, amsterdamDay(now), lang));
  const src = demoSrc ?? q.data;
  // Rebuilt when the data, the Amsterdam day, the language or the digits change, not on every render (`digits`: the labels carry them).
  return useMemo(() => {
    if (!src) return undefined;
    const view = buildAgenda({ today, tasks: src.tasks, payments: src.payments, filter });
    const sections = buildAgendaSections(view, { lang, today, markers: src.marks, now, sharing: src.sharing });
    return { sections: 'oneGroup' in src && src.oneGroup ? oneWeekGroup(sections, lang) : sections, empty: sections.length === 0 && filter === 'all', pastCount: src.pastCount, sharing: src.sharing, ...('missing' in src ? { missing: src.missing } : {}) };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `minute` stands for `now`
  }, [src, today, minute, lang, digits, filter]);
}

/** Today's Coming up: the next three items of the Agenda. Empty while the Agenda loads and when nothing is ahead: the block is then not drawn. */
export function useComingUp(): ComingUpRow[] {
  const demo = useSession((s) => s.demo);
  const lang = useSession((s) => s.lang);
  const digits = useSession((s) => s.digits);
  const [today, time] = amsterdamStamp(useClock()).split('T');
  const { data } = useQuery(agendaQuery(demo, today, lang));
  // `digits`: the labels carry them.
  return useMemo(
    () => (demo ? DEMO_COMING_UP : data ? nextItems({ today, time, tasks: data.tasks, payments: data.payments }) : []).map((i) => comingUpRowOf(i, lang)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `digits` is read inside the formatters
    [demo, data, today, time, lang, digits],
  );
}

/** Past: done to-dos and past appointments (they are closed daily), a page at a time, the latest first. */
export function useAgendaPast(enabled: boolean): { data: AgendaRow[] | undefined; fetchNextPage: () => void } {
  const demo = useSession((s) => s.demo);
  const lang = useSession((s) => s.lang);
  const digits = useSession((s) => s.digits);
  const q = useInfiniteQuery({
    queryKey: [qk.agendaPast, demo, lang], meta: FORMATTED,
    enabled: enabled && !demo,
    initialPageParam: null as DoneCursor | null,
    queryFn: async ({ pageParam }) => {
      const db = getDb();
      await closePastTasksDaily(db, new Date());
      const page = await listDoneTasks(db, pageParam);
      return { next: page.next, rows: (await inLanguage(db, page.rows.map(toAgendaTask), lang)).tasks };
    },
    getNextPageParam: (last: { next: DoneCursor | null }) => last.next ?? undefined,
  });
  const data = useMemo(() => {
    const tasks = demo ? DEMO_PAST.map((k) => shownTask(k, demoTexts(k, lang))) : q.data?.pages.flatMap((p) => p.rows);
    return tasks?.map((k) => pastRowOf(k, lang));
  }, [demo, q.data, lang, digits]);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = q;
  const more = useMemo(() => () => { if (hasNextPage && !isFetchingNextPage) void fetchNextPage(); }, [hasNextPage, isFetchingNextPage, fetchNextPage]);
  return { data, fetchNextPage: more };
}

export type AgendaSave = (ManualTaskInput & { id?: undefined }) | ({ id: number } & Partial<ManualTaskInput>);

/** Every Agenda write: it re-evaluates the item's alerts, asks for one notification reschedule and refreshes what reads tasks. */
export function useAgendaWrites() {
  const client = useQueryClient();
  const settle = async (id?: number) => {
    const db = getDb();
    const task = id != null ? await getTask(db, id) : null;
    if (task) await alertsForTask(db, task, getClock()());
    if (!useSession.getState().demo) requestReschedule(getDb); // the demo schedules no real notifications (as the other writers)
    await invalidate(client, 'agendaEdit');
  };
  return {
    /** A new item (no id) or an edit of one (the fields given); returns the item's id. */
    async save(input: AgendaSave): Promise<number> {
      const db = getDb();
      if (input.id == null) {
        const id = await addManualTask(db, input, new Date());
        await settle(id);
        return id;
      }
      const { id, ...patch } = input;
      await editTask(db, id, patch, new Date());
      await settle(id);
      return id;
    },
    async remove(id: number): Promise<void> {
      const db = getDb(), now = new Date();
      await dropTaskAlerts(db, id, now);
      await deleteTask(db, id, now);
      await settle();
    },
    /** The to-do's ring: done drops its alerts, not done brings them back. */
    async setDone(id: number, done: boolean): Promise<void> {
      const db = getDb(), now = new Date();
      await setTaskStatus(db, id, done ? 'done' : 'open', now);
      if (done) await dropTaskAlerts(db, id, now);
      await settle(done ? undefined : id);
    },
  };
}

/** An item as it is stored, and for one of a mail what its page shows (`texts`) and can still ask for (`missing`). */
export type AgendaItemModel = AgendaTask & { texts?: AgendaTexts; missing?: ReadItem[] };
/**
 * One task for the sheets, read fresh (the list rows are translated views, not the row). Undefined while it is read and for a new one; null
 * when it is gone: no row, or the row without its text that a deleted mail item leaves. The demo has item 2 only (the frames' Tandarts).
 */
export function useAgendaItem(id: number | undefined): AgendaItemModel | null | undefined {
  const demo = useSession((s) => s.demo);
  const lang = useSession((s) => s.lang);
  const q = useQuery({
    queryKey: [qk.agenda, 'item', id, lang], meta: FORMATTED, enabled: id != null && !demo,
    queryFn: async (): Promise<AgendaItemModel | null> => {
      const db = getDb();
      const r = await getTask(db, id!);
      if (!r || (r.status === 'dismissed' && !r.title)) return null;
      const task = toAgendaTask(r);
      const { texts, missing } = await readAgendaTexts(db, [task], lang, { summary: true });
      return { ...task, texts: texts.get(task.id), missing };
    },
  });
  const demoItem = useMemo(() => { const k = demo && id != null ? DEMO_AGENDA(null).tasks.find((x) => x.id === id) : undefined; return k && { ...k, texts: demoTexts(k, lang) }; }, [demo, id, lang]);
  if (demo) return id == null ? undefined : demoItem ?? null;
  return q.data;
}

/** "Open e-mail": the message on the web, or null when the task has no mail any more (always null in the demo). */
export function useAgendaMailUrl(id: number | undefined, enabled: boolean): string | null {
  const demo = useSession((s) => s.demo);
  const q = useQuery({
    queryKey: [qk.agenda, 'mail', id], enabled: enabled && id != null && !demo,
    queryFn: async () => { const m = (await taskMailLinks(getDb(), [id!])).get(id!); return m ? mailUrl(m.provider, m.messageId, m.address, m.kind) : null; },
  });
  return q.data ?? null;
}
