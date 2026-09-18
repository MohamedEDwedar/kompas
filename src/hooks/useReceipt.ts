import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { getReceipt } from '@/data/repos/receipts';
import { useSession } from '@/state/session';

export function useReceipt(id: number) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: ['receipt', demo, state, lang, id],
    queryFn: () => getReceipt(getDb(), id),
  });
}
