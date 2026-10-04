import { useQuery } from '@tanstack/react-query';
import { qk } from './queryKeys';
import { getDb } from '@/data/db';
import { usualStore } from '@/services/shopping/usualStore';
import { useClock } from '@/lib/clock';
import { amsterdamDay } from '@/lib/dates';
import { useSession } from '@/state/session';

/** The key of the owner's usual store (null until there is one; the demo has none: its frame marks the first). */
export function useUsualStore(): string | null {
  const demo = useSession((s) => s.demo);
  const today = amsterdamDay(useClock());
  return useQuery({ queryKey: [qk.stores, 'usual', today], enabled: !demo, queryFn: () => usualStore(getDb(), today) }).data ?? null;
}
