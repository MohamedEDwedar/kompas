import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listUnlinkedReceipts, type UnlinkedReceipt } from '@/data/repos/receipts';
import { useSession } from '@/state/session';

export type { UnlinkedReceipt };

export function useUnlinkedReceipts() {
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const lang = useSession((s) => s.lang);
  return useQuery({
    queryKey: ['unlinkedReceipts', demo, state, lang],
    queryFn: () => listUnlinkedReceipts(getDb()),
  });
}
