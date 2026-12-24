import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { fixture } from '@/data/demo/fixture';
import { demoReceiptRows } from '@/data/demo/money';
import { listReceiptsPage, type ReceiptListFilter, type ReceiptListRow } from '@/data/repos/receipts';
import { resolvePeriod } from '@/engine/period';
import { descriptorOf } from '@/integrations/receipts/descriptors';
import { trName } from '@/i18n';
import { storeName } from '@/i18n/compose';
import { useClock } from '@/lib/clock';
import { formatDay } from '@/lib/dates';
import { formatCents } from '@/lib/money';
import { FORMATTED } from '@/lib/queryMeta';
import { receiptSourceLabel } from '@/services/receipts/sourceLabel';
import { usePeriod } from '@/state/period';
import { useSession, type Lang } from '@/state/session';
import { qk } from './queryKeys';
import { cycleEnv } from './useResolvedPeriod';

export const RECEIPTS_PAGE = 20;
export interface ReceiptListItem { id: number; title: string; sourceLabel: string; date: string; amount: string; linked: boolean; refunded: boolean }
export type ReceiptsFilters = Pick<ReceiptListFilter, 'source' | 'linked' | 'search'>;
type Cursor = NonNullable<ReceiptListFilter['after']> | null;

export function receiptItem(r: ReceiptListRow, lang: Lang): ReceiptListItem {
  return {
    id: r.id, title: storeName(trName(r.merchant, lang), lang), sourceLabel: receiptSourceLabel(r, lang), date: formatDay(r.purchasedAt.slice(0, 10), lang),
    amount: formatCents(r.totalCents, { lang }), linked: r.linked, refunded: r.refunded,
  };
}

/** The demo's rows under the same filters as the reader's (listReceiptsPage). */
function demoRows(f: ReceiptsFilters): ReceiptListRow[] {
  const kind = (r: ReceiptListRow) => {
    const k = descriptorOf(r.source)?.kind;
    return k === 'mail' ? 'email' : k === 'store' ? 'shop' : r.manual ? 'hand' : 'scan';
  };
  const search = f.search?.trim().toLowerCase() ?? '';
  const found = (r: ReceiptListRow) => r.merchant.toLowerCase().includes(search) || (search !== '' && (fixture.receiptItems ?? []).some((i) => i.receiptId === r.id && i.name.toLowerCase().includes(search)));
  return demoReceiptRows.filter((r) => (!f.source || kind(r) === f.source) && (f.linked == null || r.linked === f.linked) && found(r));
}

/**
 * Money → Receipts: the period's receipts, a page at a time. Every receipt, whatever Money's Mine / Shared choice is.
 * A typed search is debounced by the screen.
 */
export function useReceiptsList(filters: ReceiptsFilters) {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const sel = usePeriod((s) => s.sel);
  return useInfiniteQuery({
    queryKey: [qk.receiptsList, demo, state, lang, sel, filters], meta: FORMATTED, placeholderData: keepPreviousData,
    initialPageParam: null as Cursor,
    queryFn: async ({ pageParam }): Promise<{ items: ReceiptListItem[]; next: Cursor }> => {
      if (demo) {
        // The frames' rows are this period's; an earlier one shows them too, as Money does.
        return { items: state === 'empty' ? [] : demoRows(filters).map((r) => receiptItem(r, lang)), next: null };
      }
      const db = getDb();
      const p = resolvePeriod(sel, await cycleEnv(db, now));
      const rows = await listReceiptsPage(db, { ...filters, period: { from: p.window.start, to: p.window.end }, limit: RECEIPTS_PAGE, after: pageParam });
      const last = rows[rows.length - 1];
      return { items: rows.map((r) => receiptItem(r, lang)), next: rows.length === RECEIPTS_PAGE && last ? { purchasedAt: last.purchasedAt, id: last.id } : null };
    },
    getNextPageParam: (page) => page.next,
  });
}
