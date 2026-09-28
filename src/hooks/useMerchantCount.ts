import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { countByMerchant } from '@/data/repos/transactions';
import { useSession } from '@/state/session';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';

// CategoryPicker's "apply to N earlier transactions" (TransactionDetail's "Wijzig" link, Task 9).
export function useMerchantCount(merchantKey: string, excludeId: number) {
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const lang = useSession((s) => s.lang);
  return useQuery({
    queryKey: [qk.merchantCount, demo, state, lang, merchantKey, excludeId], meta: FORMATTED,
    queryFn: () => countByMerchant(getDb(), merchantKey, excludeId),
  });
}
