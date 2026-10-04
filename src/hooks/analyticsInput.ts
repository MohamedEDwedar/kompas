import type { QueryClient } from '@tanstack/react-query';
import type { Db } from '@/data/db';
import { loadAnalyticsInput } from '@/data/repos/analytics';
import type { Cycle } from '@/engine/cycle';
import type { AnalyticsInput } from '@/engine/itemAnalytics';
import { qk } from './queryKeys';

/**
 * Performance A: the item-analytics input (13 cycles of receipt lines and spend transactions) is one cached query that
 * every Insights screen reads — Groceries, a subcategory, a product, Movers, Compare — instead of each screen (and each
 * helper inside it) loading it again. It holds no text, so one entry serves every language; a write to transactions,
 * receipts or the plan invalidates it (queryKeys.ts: `analytics`). The demo reads its fixture instead.
 */
export function analyticsInput(client: Pick<QueryClient, 'fetchQuery'>, db: Db, cycle: Cycle, o: { demo: boolean; state: string | null; payday: number | null; salaryDates?: string[] }): Promise<AnalyticsInput> {
  return client.fetchQuery({
    queryKey: [qk.analytics, o.demo, o.state, cycle.start, cycle.end],
    queryFn: () => loadAnalyticsInput(db, cycle, o.payday, o.salaryDates),
    // Fresh until a write invalidates it (an invalidated query is stale whatever its staleTime).
    staleTime: Infinity,
  });
}
