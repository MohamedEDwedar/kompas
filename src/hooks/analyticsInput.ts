import type { QueryClient } from '@tanstack/react-query';
import type { Db } from '@/data/db';
import { analyticsInputForPeriod, loadAnalyticsInput } from '@/data/repos/analytics';
import type { Cycle } from '@/engine/cycle';
import type { AnalyticsInput } from '@/engine/itemAnalytics';
import type { ResolvedPeriod } from '@/engine/period';
import { qk } from './queryKeys';

type Options = { demo: boolean; state: string | null; payday: number | null; salaryDates?: string[] };

/**
 * Performance A: the item-analytics input (13 cycles of receipt lines and spend transactions) is one cached query that
 * every Insights screen reads — Groceries, a subcategory, a product, Movers, Compare — instead of each screen (and each
 * helper inside it) loading it again. It holds no text, so one entry serves every language; a write to transactions,
 * receipts or the plan invalidates it (queryKeys.ts: `analytics`). The demo reads its fixture instead.
 */
export function analyticsInput(client: Pick<QueryClient, 'fetchQuery'>, db: Db, cycle: Cycle, o: Options): Promise<AnalyticsInput> {
  return client.fetchQuery({
    queryKey: [qk.analytics, o.demo, o.state, cycle.start, cycle.end, 'cycle'],
    queryFn: () => loadAnalyticsInput(db, cycle, o.payday, o.salaryDates),
    // Fresh until a write invalidates it (an invalidated query is stale whatever its staleTime).
    staleTime: Infinity,
  });
}

/**
 * The same cache for the Money period: a payday period is the entry above (one load shared with the Insights screens), a
 * custom range is its own entry, the range and the one before it.
 */
export function periodAnalytics(client: Pick<QueryClient, 'fetchQuery'>, db: Db, p: ResolvedPeriod, o: Options): Promise<AnalyticsInput> {
  if (p.sel.kind === 'cycle') return analyticsInput(client, db, p.cycle, o);
  return client.fetchQuery({
    queryKey: [qk.analytics, o.demo, o.state, p.cycle.start, p.cycle.end, 'range'],
    queryFn: () => analyticsInputForPeriod(db, p, o),
    staleTime: Infinity,
  });
}
