// Boodschappenlijst (spec 2026-09-27): the overview. The open lists (day, week, month, once) with their progress, and the
// finished ones a page at a time by the keyset cursor. Raw numbers only; the screen words them once per data change.
import { useCallback, useMemo } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidate, qk } from './queryKeys';
import { getDb, type Db } from '@/data/db';
import { DEMO_LISTS } from '@/data/demo/lists';
import { closedLists, createList, listProgress, openLists, type List, type Rhythm } from '@/data/repos/shopping';
import { periodFor } from '@/engine/shopping';
import { listStores } from '@/services/stores/queries';
import { reuseList } from '@/services/shopping/lists';
import { useClock } from '@/lib/clock';
import { addDays, amsterdamDay } from '@/lib/dates';
import { useSession } from '@/state/session';

export interface ListCard { id: number; name: string; rhythm: Rhythm; startsOn: string; endsOn: string; done: number; total: number; plannedCents: number | null; paidCents: number | null }
type Cursor = { closedAt: string; id: number };

export const HISTORY_PAGE = 20;
/** How many of the owner's usual stores a new list compares in by default. */
export const USUAL_STORES = 3;
const RANK: Record<Rhythm, number> = { day: 0, week: 1, month: 2, once: 3 };
/** What a new list is called: the owner's own words, Dutch like the prototype's sheet (a name is data, never translated). */
export const DEFAULT_NAME: Record<Rhythm, string> = { day: 'Dagboodschappen', week: 'Weekboodschappen', month: 'Maandvoorraad', once: 'Boodschappen' };

async function cards(db: Db, lists: List[]): Promise<ListCard[]> {
  const progress = new Map((await listProgress(db, lists.map((l) => l.id))).map((p) => [p.listId, p]));
  return lists.map((l) => {
    const p = progress.get(l.id);
    return { id: l.id, name: l.name, rhythm: l.rhythm, startsOn: l.startsOn, endsOn: l.endsOn, done: p?.done ?? 0, total: p?.total ?? 0, plannedCents: p?.plannedCents ?? null, paidCents: p?.paidCents ?? null };
  });
}

/** The open lists, in rhythm order (day, week, month, once), then by the day they end (the hook's queryFn; the perf test times it). */
export async function loadOpenLists(db: Db): Promise<ListCard[]> {
  return (await cards(db, await openLists(db))).sort((a, b) => RANK[a.rhythm] - RANK[b.rhythm] || a.endsOn.localeCompare(b.endsOn) || a.id - b.id);
}

export async function loadHistoryPage(db: Db, before: Cursor | null): Promise<{ rows: ListCard[]; next: Cursor | null }> {
  const page = await closedLists(db, { before, limit: HISTORY_PAGE });
  return { rows: await cards(db, page.rows), next: page.next };
}

/** A new list for the day's period, compared in the owner's three biggest stores of the last three months. */
export async function createListFor(db: Db, rhythm: Rhythm, now: Date): Promise<number> {
  const today = amsterdamDay(now);
  const top = await listStores(db, { cycle: { start: addDays(today, -91), end: today }, sort: 'spend', query: '', today });
  return createList(db, { name: DEFAULT_NAME[rhythm], rhythm, ...periodFor(rhythm, today), stores: top.slice(0, USUAL_STORES).map((s) => s.key) }, now);
}

/** Sheet/NewList's Create: the owner's name, rhythm and stores, for the period of today (the demo writes nothing). */
export function useCreateList() {
  const demo = useSession((s) => s.demo);
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (v: { name: string; rhythm: Rhythm; stores: string[]; now: Date }) => {
      if (demo) return DEMO_LISTS.current[1].id;
      const id = await createList(getDb(), { name: v.name, rhythm: v.rhythm, ...periodFor(v.rhythm, amsterdamDay(v.now)), stores: v.stores }, v.now);
      await invalidate(client, 'listEdit');
      return id;
    },
  });
}

export function useLists() {
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const client = useQueryClient();
  const now = useClock();
  const open = useQuery({ queryKey: [qk.lists, demo, 'open'], enabled: !demo, queryFn: () => loadOpenLists(getDb()) });
  const past = useInfiniteQuery({
    queryKey: [qk.lists, demo, 'history'], enabled: !demo, initialPageParam: null as Cursor | null,
    queryFn: ({ pageParam }) => loadHistoryPage(getDb(), pageParam),
    getNextPageParam: (last: { next: Cursor | null }) => last.next ?? undefined,
  });
  const current = useMemo<ListCard[] | undefined>(() => (demo ? (state === 'empty' ? [] : DEMO_LISTS.current) : open.data), [demo, state, open.data]);
  const history = useMemo<ListCard[] | undefined>(() => (demo ? (state === 'empty' ? [] : DEMO_LISTS.history) : past.data?.pages.flatMap((p) => p.rows)), [demo, state, past.data]);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = past;
  const loadMore = useCallback(() => { if (hasNextPage && !isFetchingNextPage) void fetchNextPage(); }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  /** A list of this rhythm for the current period; resolves to its id (the demo's first list). */
  const create = useCallback(async (rhythm: Rhythm) => {
    if (demo) return DEMO_LISTS.current[1].id;
    const id = await createListFor(getDb(), rhythm, now);
    await invalidate(client, 'listEdit');
    return id;
  }, [demo, client, now]);
  /** "Use again": a new list of the current period from a finished one. */
  const reuse = useCallback(async (listId: number) => {
    if (demo) return DEMO_LISTS.current[1].id;
    const id = await reuseList(getDb(), listId, now);
    await invalidate(client, 'listEdit');
    return id;
  }, [demo, client, now]);

  return { current, history, hasMore: !!hasNextPage, loadMore, create, reuse };
}
