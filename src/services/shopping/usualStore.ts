import { CATEGORY_KEY } from '@/lib/categoryKeys';
import type { Db } from '@/data/db';
import { addDays } from '@/lib/dateMath';
import { listStores, type StoreRow } from '@/services/stores/queries';

// The one definition of "the usual store" (prototype Sheet/ListStores: "where you spent the most in the last 3 months"):
// among the owner's grocers (every store while none is known as one) the biggest spend of the last 91 days. Savings are
// shown against it, a new list compares in the first few, and the stores sheet marks it.
export const USUAL_DAYS = 91;

export async function usualStores(db: Db, today: string): Promise<StoreRow[]> {
  const rows = await listStores(db, { cycle: { start: addDays(today, -USUAL_DAYS), end: today }, sort: 'spend', query: '', today });
  const grocers = rows.filter((r) => r.categoryKey === CATEGORY_KEY.groceries);
  return [...(grocers.length ? grocers : rows)].sort((a, b) => b.cycleCents - a.cycleCents || b.allCents - a.allCents);
}

export async function usualStore(db: Db, today: string): Promise<string | null> {
  return (await usualStores(db, today))[0]?.key ?? null;
}
