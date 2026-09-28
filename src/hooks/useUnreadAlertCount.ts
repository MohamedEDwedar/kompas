import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { countUnreadAlerts } from '@/data/repos/alerts';
import { useClock } from '@/lib/clock';
import { useSession } from '@/state/session';
import { qk } from './queryKeys';

// The unread Inbox count: the header bell's badge and the side navigation's Inbox badge read the same query
// (one cache entry), so the two never disagree.
export function useUnreadAlertCount(): number {
  const now = useClock(); // a scheduled alert counts from its time on (Phase 6a)
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const { data } = useQuery({
    // Performance A: a count, the same in every language — no `lang` in the key (a language switch refetched it).
    queryKey: [qk.inboxUnread, demo, state],
    queryFn: () => countUnreadAlerts(getDb(), now),
  });
  return data ?? 0;
}
