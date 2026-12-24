import { sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import type { ItemLine } from '@/engine/itemAnalytics';
import { storeKeyForName } from '@/normalise/merchant';
import { isIntermediary } from '@/normalise/intermediary';
import { aliasMap } from './purchases';
import { storeDisplayNames } from './queries';

type Debit = [number, string, string | null, string | null, string];

/**
 * Receipt lines under their shop's identity, as the Shops screen reads a receipt (purchases.ts buildLedgers): a linked
 * receipt is its debit's shop (a payment service's debit: the shop the receipt names), an unlinked one the shop its
 * merchant text names, spellings joined by the alias map. `store` becomes the store key; `names` gives each its name.
 */
export async function lineShops(db: Db, lines: ItemLine[]): Promise<{ lines: ItemLine[]; names: Record<string, string> }> {
  const ids = [...new Set(lines.flatMap((l) => (l.store && l.transactionId != null ? [l.transactionId] : [])))];
  const [{ resolve }, debits] = await Promise.all([
    aliasMap(db),
    ids.length
      ? (db.values<Debit>(sql`select id, merchant_key, counterparty_name, display_name, description_raw from transactions where id in (select value from json_each(${JSON.stringify(ids)}))`) as unknown as Promise<Debit[]>)
      : Promise.resolve<Debit[]>([]),
  ]);
  const byId = new Map(debits.map((d) => [d[0], d]));
  const shopOf = (l: ItemLine & { store: string }) => {
    const named = resolve(storeKeyForName(l.store));
    const debit = l.transactionId != null ? byId.get(l.transactionId) : undefined;
    if (!debit) return named;
    const [, key, counterparty, displayName, description] = debit;
    return isIntermediary(counterparty ?? displayName ?? key.replace(/^name:/, ''), description) ? named : resolve(key);
  };
  const mapped = lines.map((l) => (l.store ? { ...l, store: shopOf({ ...l, store: l.store }) } : l));
  const names = await storeDisplayNames(db, [...new Set(mapped.flatMap((l) => (l.store ? [l.store] : [])))]);
  return { lines: mapped, names };
}
