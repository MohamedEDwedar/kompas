import type { Db } from '@/data/db';
import { storeVariants } from '@/data/schema';
import { normaliseName, storeKeyForName } from '@/normalise/merchant';
import { jaroWinkler } from '@/normalise/similarity';
import { maySendName, transferNamedKeys } from './identity';
import { aliasMap } from './purchases';
import { listStores, type StoreRow } from './queries';

// Winkels (stores spec §2.5.4): a store named the way the owner says it ("ah", "bol", "Albert Hein") found through
// the store identity — the store's name or key, then any of its spellings, then a word or part of either, then a
// fuzzy name — among the stores Winkels lists. Used by the chat tool store_spend.

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const FUZZY = 0.85;
const SUGGESTIONS = 3;

export async function findStore(db: Db, query: string, o: { cycle: { start: string; end: string }; today: string }): Promise<{ store: StoreRow } | { suggestions: string[] }> {
  const q = fold(query);
  const stores = await listStores(db, { ...o, sort: 'spend', query: '' });
  if (!q || !stores.length) return { suggestions: [] };
  const { resolve } = await aliasMap(db);
  const spellings = new Map<string, string[]>();
  for (const v of await db.select({ key: storeVariants.aliasKey, name: storeVariants.rawName }).from(storeVariants)) {
    const s = resolve(v.key);
    spellings.set(s, [...(spellings.get(s) ?? []), v.name]);
  }
  const byKey = resolve(storeKeyForName(query));
  const qn = normaliseName(query);
  const words = (s: string) => fold(s).split(/[^a-z0-9]+/).filter(Boolean);
  const scored = stores.map((s) => {
    const names = [s.name, ...(spellings.get(s.key) ?? [])];
    const fuzzy = Math.max(...names.map((n) => jaroWinkler(q, fold(n))));
    const tier = fold(s.name) === q || s.key === byKey ? 4
      : names.some((n) => fold(n) === q || (qn && normaliseName(n) === qn)) ? 3
      : q.length >= 2 && names.some((n) => fold(n).includes(q) || words(n).some((w) => w.startsWith(q))) ? 2
      : fuzzy >= FUZZY ? 1 : 0;
    return { s, tier, fuzzy };
  });
  const best = scored.filter((x) => x.tier > 0).sort((a, b) => b.tier - a.tier || b.fuzzy - a.fuzzy || b.s.yearCents - a.s.yearCents)[0];
  if (best) return { store: best.s };
  // Suggestions name only stores whose names may leave the phone.
  const transferNamed = await transferNamedKeys(db);
  return { suggestions: scored.filter((x) => x.fuzzy > 0 && maySendName(x.s.key, x.s.name, transferNamed)).sort((a, b) => b.fuzzy - a.fuzzy).slice(0, SUGGESTIONS).map((x) => x.s.name) };
}

/**
 * The key a link to the store may carry: the store key, or another key of the store (the detail resolves any key of
 * a store); never an `iban:` key or a transfer-named `name:` key (it may spell a person's name); null when none.
 */
export async function linkKeyFor(db: Db, store: string, transferNamed: ReadonlySet<string>): Promise<string | null> {
  const { members } = await aliasMap(db);
  return members(store).find((k) => !k.startsWith('iban:') && !transferNamed.has(k)) ?? null;
}
