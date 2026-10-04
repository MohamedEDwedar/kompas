import { asc, eq, getTableColumns, inArray, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { categories, merchantRules, products, shoppingItems, subcategories } from '@/data/schema';
import { getList, type List } from '@/data/repos/shopping';
import { chainOf, storeLabel } from '@/data/repos/products';
import { priceStoreOf } from '@/integrations/prices/chains';
import { descriptorOf } from '@/integrations/receipts/descriptors';
import { suggestionsFor, type Due } from './lists';

// One list's page, in a handful of statements whatever its length (AGENTS §7): the list, its items with their product names
// and category, when and where each product was last bought, and the receipts that ticked items off. What is due again is
// its own read (loadSuggestions): the page does not wait on it.
export interface ItemView {
  id: number; text: string; productId: number | null; canonicalName: string | null; nameEn: string | null; nameAr: string | null; categoryKey: string | null;
  qty: number; unit: 'pc' | 'kg' | 'l' | null; always: boolean; checked: boolean;
  plannedStore: string | null; plannedCents: number | null; paidCents: number | null;
  lastBought: string | null; lastStore: string | null;
}
export interface ReceiptView { store: string; day: string }
/** `storeNames`: the display name (merchant rule) of each of the list's stores that is no chain, by key; a store with no rule has none. */
export interface ListDetail { list: List; items: ItemView[]; receipts: ReceiptView[]; storeNames?: Record<string, string> }

type Bought = [number, string, string, string];
async function lastBought(db: Db, productIds: number[]): Promise<Map<number, { day: string; store: string }>> {
  if (!productIds.length) return new Map();
  // the bare columns come from the row holding max(): the latest purchase
  const rows = (await db.values<Bought>(sql`
    select ri.product_id, max(r.purchased_at), r.source, r.merchant from receipt_items ri join receipts r on r.id = ri.receipt_id
      where ri.product_id in (${sql.join(productIds.map((i) => sql`${i}`), sql`, `)}) group by ri.product_id`)) as unknown as Bought[];
  return new Map(rows.map(([id, at, source, merchant]) => [id, { day: at.slice(0, 10), store: (descriptorOf(chainOf(source, merchant))?.shortName ?? storeLabel(chainOf(source, merchant))) }]));
}

/** The receipts that paid for this list's items, one row each, oldest first (the "From 2 receipts" line). */
async function receiptsOf(db: Db, listId: number): Promise<ReceiptView[]> {
  const rows = (await db.values<[string, string, string]>(sql`
    select distinct r.purchased_at, r.source, r.merchant from shopping_items s join receipt_items ri on ri.id = s.receipt_item_id join receipts r on r.id = ri.receipt_id
      where s.list_id = ${listId} order by r.purchased_at, r.id`)) as unknown as [string, string, string][];
  return rows.map(([at, source, merchant]) => ({ store: storeLabel(chainOf(source, merchant)), day: at.slice(0, 10) }));
}

export async function loadListDetail(db: Db, id: number, today: string): Promise<ListDetail | null> {
  const list = await getList(db, id);
  if (!list) return null;
  const rows = await db.select({ ...getTableColumns(shoppingItems), canonicalName: products.canonicalName, nameEn: products.nameEn, nameAr: products.nameAr, categoryKey: categories.key })
    .from(shoppingItems).leftJoin(products, eq(products.id, shoppingItems.productId))
    .leftJoin(subcategories, eq(subcategories.id, products.subcategoryId)).leftJoin(categories, eq(categories.id, subcategories.categoryId))
    .where(eq(shoppingItems.listId, id)).orderBy(asc(shoppingItems.sort), asc(shoppingItems.id));
  const bought = await lastBought(db, [...new Set(rows.flatMap((r) => (r.productId != null ? [r.productId] : [])))]);
  const items = rows.map<ItemView>((r) => ({
    id: r.id, text: r.text, productId: r.productId, canonicalName: r.canonicalName, nameEn: r.nameEn, nameAr: r.nameAr, categoryKey: r.categoryKey,
    qty: r.qty, unit: r.unit, always: !!r.always, checked: !!r.checked, plannedStore: r.plannedStore, plannedCents: r.plannedCents, paidCents: r.paidCents,
    lastBought: (r.productId != null && bought.get(r.productId)?.day) || null, lastStore: (r.productId != null && bought.get(r.productId)?.store) || null,
  }));
  const own = list.storeKeys.filter((k) => !priceStoreOf(k));
  const rules = own.length ? await db.select({ key: merchantRules.merchantKey, name: merchantRules.displayName }).from(merchantRules).where(inArray(merchantRules.merchantKey, own)) : [];
  return {
    list, items, storeNames: Object.fromEntries(rules.map((r) => [r.key, r.name])),
    receipts: items.some((i) => i.paidCents != null) ? await receiptsOf(db, id) : [],
  };
}

/** What is due again for an open list (rhythm over a year of purchases): read apart from the page. */
export function loadSuggestions(db: Db, id: number, today: string): Promise<Due[]> {
  return suggestionsFor(db, id, today);
}
