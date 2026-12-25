import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { demoBalance } from '@/data/demo/household';
import { getClock } from '@/lib/clock';
import { loadBalance, type BalanceView } from '@/sharing/settle';
import { useSession } from '@/state/session';
import { qk } from './queryKeys';

/** Who owes whom, the one read behind Plan → Shared, the line on Today, the Plan hub, Settings and the leave dialog: null without a household, undefined while loading. */
export function useBalance() {
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.sharingSplit, demo, state],
    queryFn: async (): Promise<BalanceView | null> => (demo ? demoBalance(state) : loadBalance(getDb(), getClock()())),
  });
}
