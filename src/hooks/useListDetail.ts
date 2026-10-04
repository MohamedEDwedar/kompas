// Boodschappenlijst (spec 2026-09-27): one list's page. The list with its items, what is due again and the sums, in the
// raw numbers the screen words once per data change; and every write behind it. A tick is an optimistic patch of the cached
// page plus ONE statement (no refetch of the page itself); everything else refetches through `listEdit`.
import { useCallback, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidate, qk } from './queryKeys';
import { getDb } from '@/data/db';
import { demoListDetail, demoSuggestions } from '@/data/demo/listDetail';
import { addItem, deleteList, listItems, removeItem, setWordLink, skipSuggestion as skipDue, updateItem, updateList, type Rhythm } from '@/data/repos/shopping';
import { loadListDetail, loadSuggestions, type ItemView, type ListDetail } from '@/services/shopping/detail';
import { resolveTyped } from '@/services/shopping/addItem';
import { toViews, type CandidateView } from '@/services/shopping/candidates';
import { finishList, reuseList, type Due } from '@/services/shopping/lists';
import { nameNorm } from '@/normalise/item';
import { useClock } from '@/lib/clock';
import { amsterdamDay } from '@/lib/dates';
import { log } from '@/lib/log';
import { useSession } from '@/state/session';

export interface ListDetailModel extends ListDetail {
  done: number; total: number; plannedCents: number | null; paidCents: number | null; mode: 'open' | 'closed';
}
export type Added = { kind: 'linked' | 'free'; itemId: number } | { kind: 'pick'; itemId: number; options: CandidateView[] };
export interface NewItem { qty?: number; unit?: 'pc' | 'kg' | 'l' | null; always?: boolean }

const sum = (xs: (number | null)[]) => (xs.some((x) => x != null) ? xs.reduce<number>((a, x) => a + (x ?? 0), 0) : null);
const norm = (s: string) => nameNorm(s) || s.trim().toLowerCase();

export function summarise(d: ListDetail): ListDetailModel {
  return {
    ...d, done: d.items.filter((i) => i.checked).length, total: d.items.length,
    plannedCents: sum(d.items.map((i) => i.plannedCents)), paidCents: sum(d.items.map((i) => i.paidCents)), mode: d.list.status === 'open' ? 'open' : 'closed',
  };
}

const suggestionsKey = (idParam: string, demo: boolean, state: string | null) => [qk.listSuggestions, idParam, demo, demo ? state : null] as const;

/** What is due again for an open list: its own query, so the page paints without waiting for the rhythm. */
export function useListSuggestions(idParam: string, enabled = true): Due[] {
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const today = amsterdamDay(useClock());
  const id = Number(idParam);
  const q = useQuery({
    queryKey: suggestionsKey(idParam, demo, state), enabled, staleTime: demo ? Infinity : undefined,
    queryFn: async () => (demo ? demoSuggestions(state) : Number.isInteger(id) ? loadSuggestions(getDb(), id, today) : []),
  });
  return enabled ? q.data ?? [] : [];
}

export function useListDetail(idParam: string) {
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const client = useQueryClient();
  const now = useClock();
  const id = Number(idParam);
  const today = amsterdamDay(now);
  const key = useMemo(() => [qk.listDetail, idParam, demo, demo ? state : null] as const, [idParam, demo, state]);
  const q = useQuery({
    queryKey: key, staleTime: demo ? Infinity : undefined,
    queryFn: async () => (demo ? demoListDetail(state) : Number.isInteger(id) ? loadListDetail(getDb(), id, today) : null),
  });
  const model = useMemo(() => (q.data ? summarise(q.data) : q.data), [q.data]);
  const listId = q.data?.list.id ?? id;

  const patch = useCallback((fn: (d: ListDetail) => ListDetail) => client.setQueryData<ListDetail | null>(key, (d) => (d ? fn(d) : d)), [client, key]);
  const changed = useCallback(() => invalidate(client, 'listEdit'), [client]);
  const write = useCallback(async <T,>(fn: () => Promise<T>): Promise<T> => {
    try { const r = await fn(); await changed(); return r; } catch (e) { log.error('listDetail write failed', String(e)); await changed(); throw e; }
  }, [changed]);

  const toggle = useCallback(async (itemId: number) => {
    const item = q.data?.items.find((i) => i.id === itemId);
    if (!item) return;
    const checked = !item.checked;
    patch((d) => ({ ...d, items: d.items.map((i) => (i.id === itemId ? { ...i, checked } : i)) }));
    if (demo) return;
    try {
      await updateItem(getDb(), itemId, { checked: checked ? 1 : 0, checkedAt: checked ? now.toISOString() : null }, now);
      await invalidate(client, 'listEdit', [qk.listDetail, qk.listPrices]); // a tick changes no price
    } catch (e) { log.error('listDetail toggle failed', String(e)); await changed(); throw e; }
  }, [q.data, patch, demo, now, client, changed]);

  const remove = useCallback(async (itemId: number) => {
    patch((d) => ({ ...d, items: d.items.filter((i) => i.id !== itemId) }));
    if (!demo) await write(() => removeItem(getDb(), itemId));
  }, [patch, demo, write]);

  const setAlways = useCallback(async (itemId: number, on: boolean) => {
    patch((d) => ({ ...d, items: d.items.map((i) => (i.id === itemId ? { ...i, always: on } : i)) }));
    if (!demo) await write(() => updateItem(getDb(), itemId, { always: on ? 1 : 0 }, now));
  }, [patch, demo, write, now]);

  /** The sheet's Save for one item: quantity, unit, always. */
  const update = useCallback(async (itemId: number, p: { qty: number; unit: ItemView['unit']; always: boolean }) => {
    if (!demo) await write(() => updateItem(getDb(), itemId, { qty: p.qty, unit: p.unit, always: p.always ? 1 : 0 }, now));
  }, [demo, write, now]);

  /** Typed words: a remembered or confident match links at once, an unsure one is added as the words and the caller asks which product. */
  const add = useCallback(async (text: string, o: NewItem = {}): Promise<Added> => {
    const words = text.trim();
    if (!words) throw new Error('nothing typed');
    const r = await resolveTyped(getDb(), words);
    const row = { listId, text: words, origin: 'typed' as const, ...o };
    const itemId = await write(() => addItem(getDb(), { ...row, productId: r.kind === 'linked' ? r.productId : null }, now));
    return r.kind === 'pick' ? { kind: 'pick', itemId, options: await toViews(getDb(), r.options) } : { kind: r.kind, itemId };
  }, [listId, write, now]);

  /** "None of these: keep my words": the words as they are, linked to nothing. */
  const addFree = useCallback((text: string, o: NewItem = {}) => write(() => (!text.trim() ? Promise.reject(new Error('nothing typed')) : addItem(getDb(), { listId, text: text.trim(), productId: null, origin: 'typed', ...o }, now))), [listId, write, now]);

  /** A product the owner picked among what they bought before; the typed word is remembered as theirs. */
  const addProduct = useCallback((c: Pick<CandidateView, 'productId' | 'canonicalName' | 'unit'>, typed: string, o: NewItem = {}) => write(async () => {
    if (norm(typed)) await setWordLink(getDb(), norm(typed), c.productId, 'manual', null);
    return addItem(getDb(), { listId, text: c.canonicalName, productId: c.productId, origin: 'typed', ...o, unit: o.unit ?? c.unit }, now);
  }), [listId, write, now]);

  /** The pick sheet's choice: the item takes the product and the word it was typed as is remembered. */
  const choose = useCallback((itemId: number, productId: number) => write(async () => {
    const row = (await listItems(getDb(), listId)).find((i) => i.id === itemId);
    if (row && norm(row.text)) await setWordLink(getDb(), norm(row.text), productId, 'manual', null);
    await updateItem(getDb(), itemId, { productId }, now);
  }), [listId, write, now]);

  const acceptSuggestion = useCallback((s: Pick<Due, 'productId' | 'canonicalName'>) => write(() => addItem(getDb(), { listId, text: s.canonicalName, productId: s.productId, origin: 'suggested' }, now)), [listId, write, now]);
  const skipSuggestion = useCallback(async (productId: number) => {
    client.setQueryData<Due[]>(suggestionsKey(idParam, demo, demo ? state : null), (xs) => xs?.filter((s) => s.productId !== productId));
    if (!demo) await write(() => skipDue(getDb(), listId, productId));
  }, [client, idParam, demo, state, write, listId]);

  const finish = useCallback(async (): Promise<number | null> => (demo ? 1 : write(() => finishList(getDb(), listId, now))), [demo, write, listId, now]);
  const reuse = useCallback(async (): Promise<number> => (demo ? 1 : write(() => reuseList(getDb(), listId, now))), [demo, write, listId, now]);

  const setStores = useCallback(async (keys: string[]) => { if (!demo) await write(() => updateList(getDb(), listId, { stores: keys }, now)); }, [demo, write, listId, now]);
  const setRhythm = useCallback(async (r: Rhythm) => { if (!demo) await write(() => updateList(getDb(), listId, { rhythm: r }, now)); }, [demo, write, listId, now]);
  const setShoppingDay = useCallback(async (day: string | null) => { if (!demo) await write(() => updateList(getDb(), listId, { shoppingDay: day }, now)); }, [demo, write, listId, now]);
  const rename = useCallback(async (name: string) => { if (!demo) await write(() => updateList(getDb(), listId, { name }, now)); }, [demo, write, listId, now]);
  const destroy = useCallback(async () => { if (!demo) await write(() => deleteList(getDb(), listId)); }, [demo, write, listId]);

  return {
    model: model ?? undefined, list: model?.list, items: model?.items, notFound: q.data === null, isLoading: q.isLoading,
    toggle, remove, setAlways, update, add, addFree, addProduct, choose, acceptSuggestion, skipSuggestion, finish, reuse, setStores, setRhythm, setShoppingDay, rename, destroy,
  };
}
