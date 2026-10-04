import type { Db } from '@/data/db';
import { shoppingLists } from '@/data/schema';
import { updateList } from '@/data/repos/shopping';
import { getSetting, setSetting } from '@/data/repos/settings';
import { priceStoreOf } from '@/integrations/prices/chains';

// Shopping list live fix (Oct 2026): lists were saved with merchant keys ("name:ah - jan linders") in their stores, which
// no chain pattern read, so AH was never asked. Once, every list's stores become the stores' price ids (a key with no chain
// stays as it is), one per chain. Lists already in that shape are not touched.
export const LIST_STORES_MARKER = 'lists.stores.v1';

export async function repairListStores(db: Db, now: Date): Promise<number> {
  if ((await getSetting<string>(db, LIST_STORES_MARKER)) === 'done') return 0;
  let fixed = 0;
  for (const l of await db.select().from(shoppingLists)) {
    const keys = JSON.parse(l.stores) as string[];
    const next = [...new Set(keys.map((k) => priceStoreOf(k) ?? k))];
    if (next.length === keys.length && next.every((k, i) => k === keys[i])) continue;
    await updateList(db, l.id, { stores: next }, now);
    fixed++;
  }
  await setSetting(db, LIST_STORES_MARKER, 'done');
  return fixed;
}
