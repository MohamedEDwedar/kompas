import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { getReceipt } from '@/data/repos/receipts';
import { useSession } from '@/state/session';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';

// id is nullable so a caller that doesn't yet know a transaction's receiptId (or has none) can pass
// it straight through without an extra conditional — the query simply doesn't run until it has one.
export function useReceipt(id: number | null | undefined) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.receipt, demo, state, lang, id], meta: FORMATTED,
    queryFn: () => getReceipt(getDb(), id as number),
    enabled: id != null,
  });
}
