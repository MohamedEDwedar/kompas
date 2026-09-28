import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { countUnreadAlerts } from '@/data/repos/alerts';
import { useClock } from '@/lib/clock';
import { useSession } from '@/state/session';
import { FORMATTED } from '@/lib/queryMeta';

// The unread Inbox count: the header bell's badge and the side navigation's Inbox badge read the same query
// (one cache entry), so the two never disagree.
export function useUnreadAlertCount(): number {
  const now = useClock(); // a scheduled alert counts from its time on (Phase 6a)
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const { data } = useQuery({
    // [name, demo, state, lang, …] convention (repo-wide): the fetched count itself isn't
    // language-dependent, but `lang` stays in the key for consistency with every other hook here.
    queryKey: ['inboxUnread', demo, state, lang], meta: FORMATTED,
    queryFn: () => countUnreadAlerts(getDb(), now),
  });
  return data ?? 0;
}
