import { useQuery, type QueryClient } from '@tanstack/react-query';
import { qk } from './queryKeys';
import { getDb, type Db } from '@/data/db';
import { usualStore } from '@/services/shopping/usualStore';
import { useClock } from '@/lib/clock';
import { amsterdamDay } from '@/lib/dates';
import { useSession } from '@/state/session';

const USUAL_STALE_MS = 10 * 60_000;

/** The usual store through the shared cache (the same entry as useUsualStore): a list's prices read it without rebuilding the Winkels catalog on every refetch; a write to the stores or the bank rows refreshes it. */
export const usualStoreCached = (client: Pick<QueryClient, 'fetchQuery'>, db: Db, today: string): Promise<string | null> =>
  client.fetchQuery({ queryKey: [qk.stores, 'usual', today], queryFn: () => usualStore(db, today), staleTime: USUAL_STALE_MS });

/** The key of the owner's usual store (null until there is one; the demo has none: its frame marks the first). */
export function useUsualStore(): string | null {
  const demo = useSession((s) => s.demo);
  const today = amsterdamDay(useClock());
  return useQuery({ queryKey: [qk.stores, 'usual', today], enabled: !demo, queryFn: () => usualStore(getDb(), today), staleTime: USUAL_STALE_MS }).data ?? null;
}
