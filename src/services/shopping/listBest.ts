import type { Db } from '@/data/db';
import type { ListBest } from '@/data/repos/shopping';

// C11 step 5: the name only, so that its tests compile and fail.
export async function refreshListBest(_db: Db, _listId: number, _now: Date, _skipped = 0): Promise<ListBest | null> {
  return null;
}
