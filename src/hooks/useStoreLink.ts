// Winkels (stores spec §3.1): the store a transaction's, receipt's or purchase's shop name opens, as a route, or null
// when the payee is not a store (cash, own money, income, a bill, a person) — then the name is plain text. `key` is
// the bank row's merchant key; `name` a document's printed shop name (used when there is no key). The demo opens its
// own made-up stores (src/data/demo/stores.ts).
import { useQuery } from '@tanstack/react-query';
import type { Href } from 'expo-router';
import { qk } from './queryKeys';
import { getDb } from '@/data/db';
import { demoStoreKey } from '@/data/demo/stores';
import { storeOfKey, storeOfName } from '@/services/stores/link';
import { useSession } from '@/state/session';
import { storeHref } from './useStores';

export function useStoreLink(o: { key?: string | null; name?: string | null; hasDocs?: boolean }): Href | null {
  const demo = useSession((s) => s.demo);
  const key = o.key ?? null;
  const name = o.name ?? null;
  const q = useQuery({
    queryKey: [qk.stores, 'link', key, name, !!o.hasDocs],
    enabled: !demo && !!(key || name),
    queryFn: async () => {
      const db = getDb();
      const store = key ? await storeOfKey(db, key, !!o.hasDocs) : await storeOfName(db, name ?? '');
      return store ? storeHref(store) : null;
    },
  });
  if (demo) {
    const store = (key && demoStoreKey(key)) || (name && demoStoreKey(name)) || null;
    return store ? storeHref(store) : null;
  }
  return q.data ?? null;
}
