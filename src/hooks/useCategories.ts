import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listCategories, type CategoryRow } from '@/data/repos/transactions';
import { useSession } from '@/state/session';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';

export type { CategoryRow };

// The real category taxonomy for CategoryPicker (Task 9) — every row in the categories table,
// grouped by kind by the caller. Repos never import @/i18n, so `label` stays the raw Dutch name.
export function useCategories() {
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const lang = useSession((s) => s.lang);
  return useQuery({
    queryKey: [qk.categories, demo, state, lang], meta: FORMATTED,
    queryFn: () => listCategories(getDb()),
  });
}
