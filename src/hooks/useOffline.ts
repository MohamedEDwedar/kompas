import { useQuery } from '@tanstack/react-query';
import { offlineNow } from '@/lib/offline';
import { qk } from './queryKeys';

const AGAIN_MS = 5000;
/** Whether the phone has no connection, for a page that says so; asked again while there is none. */
export function useOffline(enabled: boolean): boolean {
  const q = useQuery({ queryKey: [qk.offline], enabled, staleTime: 0, queryFn: offlineNow, refetchInterval: (r) => (r.state.data ? AGAIN_MS : false) });
  return enabled && !!q.data;
}
