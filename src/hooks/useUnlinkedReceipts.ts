import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listUnlinkedAround, listUnlinkedReceipts, type UnlinkedReceipt } from '@/data/repos/receipts';
import { useSession } from '@/state/session';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';

export type { UnlinkedReceipt };

// Every unlinked receipt, or (Phase 4, from a transaction) only those within ±days of its date.
export function useUnlinkedReceipts(aroundDate?: string, days = 3) {
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const lang = useSession((s) => s.lang);
  return useQuery({
    queryKey: [qk.unlinkedReceipts, demo, state, lang, aroundDate ?? null, days], meta: FORMATTED,
    queryFn: () => (aroundDate ? listUnlinkedAround(getDb(), aroundDate, days) : listUnlinkedReceipts(getDb())),
  });
}
