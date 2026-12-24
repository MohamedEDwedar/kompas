// Winkels (stores spec §3.1): the list of stores, searched and sorted (listStores), as the rows the screen draws. Every
// text a row shows — the name in its own direction, the meta, the amount, the sources' labels — is made here once per
// data change, never in a row's render (AGENTS.md §7). The demo shows the prototype's eight made-up stores.
import type { Href } from 'expo-router';
import { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { qk } from './queryKeys';
import { getDb, type Db } from '@/data/db';
import { getSetting } from '@/data/repos/settings';
import { listSalaryDates } from '@/data/repos/engineInputs';
import { DEMO_SPELLINGS, DEMO_STORES } from '@/data/demo/stores';
import { listStores, searchStores, type StoreRow, type StoreSort } from '@/services/stores/queries';
import { cycleFor } from '@/engine/cycle';
import { t, trName } from '@/i18n';
import { storeMeta, storeName, thisPeriod } from '@/i18n/compose';
import { useClock } from '@/lib/clock';
import { amsterdamDay, formatDay } from '@/lib/dates';
import { formatCents } from '@/lib/money';
import { FORMATTED } from '@/lib/queryMeta';
import { pathParam } from '@/navigation/pathParam';
import { useSession, type Lang } from '@/state/session';
import { SOURCE_LABEL_ID, type StoreRowView } from '@/components/StoreRow';

export type { StoreSort };
export type StoreWindow = { cycle: { start: string; end: string }; today: string; payday: number | null; salaryDates?: string[] };

/** The period and day the store figures are for: the pay cycle (by the payday and the salary's real dates), today. */
export async function storeWindow(db: Db, now: Date): Promise<StoreWindow> {
  const payday = await getSetting<number>(db, 'payday');
  const salaryDates = payday != null ? await listSalaryDates(db) : undefined;
  const c = cycleFor(payday ?? null, now, salaryDates);
  return { cycle: { start: c.start, end: c.end }, today: amsterdamDay(now), payday: payday ?? null, salaryDates };
}

/** The store's page. */
export const storeHref = (key: string) => `/shopping/shops/${pathParam(key)}` as Href;

/** A store as its row shows it, in the language. */
export function storeRowView(r: StoreRow, lang: Lang): StoreRowView {
  const name = trName(r.name, lang);
  return {
    key: r.key,
    href: storeHref(r.key),
    name: storeName(name, lang),
    badge: (name.trim()[0] ?? '?').toUpperCase(),
    categoryKey: r.categoryKey,
    meta: storeMeta(r.allCount, formatDay(r.lastDate, 'en'), lang),
    amount: r.allCents > 0 ? formatCents(r.allCents, { lang }) : '—',
    periodAmount: r.cycleCents > 0 ? thisPeriod(formatCents(r.cycleCents, { lang }), lang) : '—',
    sources: r.sources.map((source) => ({ source, label: t(SOURCE_LABEL_ID[source], lang) })),
  };
}

/** The screen's one query: the stores, searched and sorted, as rows (the hook's queryFn; the perf test times it). */
export async function loadStoreRows(db: Db, now: Date, sort: StoreSort, query: string, lang: Lang): Promise<StoreRowView[]> {
  const rows = await listStores(db, { ...(await storeWindow(db, now)), sort, query });
  return rows.map((r) => storeRowView(r, lang));
}

const DEMO_SPELLING_MAP = new Map(Object.entries(DEMO_SPELLINGS));

/** The rows (undefined while the first answer loads; the previous answer while a new search or sort loads). */
export function useStores(sort: StoreSort, query: string): StoreRowView[] | undefined {
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const lang = useSession((s) => s.lang);
  const now = useClock();
  const q = useQuery({
    queryKey: [qk.stores, demo, lang, sort, query], meta: FORMATTED, enabled: !demo, placeholderData: keepPreviousData,
    queryFn: () => loadStoreRows(getDb(), now, sort, query, lang),
  });
  const demoRows = useMemo(
    () => (demo ? (state === 'empty' ? [] : searchStores(DEMO_STORES, query, DEMO_SPELLING_MAP, sort).map((r) => storeRowView(r, lang))) : undefined),
    [demo, state, query, sort, lang],
  );
  return demo ? demoRows : q.data;
}
