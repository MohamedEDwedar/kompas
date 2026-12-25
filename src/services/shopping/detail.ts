import { asc, eq, getTableColumns, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { categories, products, shoppingItems, subcategories } from '@/data/schema';
import { getList, lastBoughtByProduct, plannedDays, type List } from '@/data/repos/shopping';
import { chainOf, storeLabel } from '@/data/repos/products';
import { storeDisplayNames } from '@/services/stores/queries';
import { priceStoreOf } from '@/integrations/prices';
import { storeShort } from './storeName';
import { shareView, type Marker } from '@/sharing/markers';

// One list's page, in a handful of statements whatever its length (AGENTS §7): the list, its items with their product names
// and category, when and where each product was last bought, and the receipts that ticked items off. What is due again is
// its own read (suggestionsFor): the page does not wait on it.
export interface ItemView {
  id: number; text: string; productId: number | null; canonicalName: string | null; nameEn: string | null; nameAr: string | null; categoryKey: string | null;
  qty: number; unit: 'pc' | 'kg' | 'l' | null; always: boolean; checked: boolean;
  plannedStore: string | null; plannedCents: number | null; paidCents: number | null;
  /** Where the planned price came from: a source's id, or 'estimate' for a guess. */
  plannedSource?: string | null;
  /** The day the planned price is from; null when the plan was chosen before Kompas kept it. */
  plannedDay?: string | null;
  lastBought: string | null; lastStore: string | null;
  /** Sharing (the list is shared with a household): who added, ticked or changed the item, and whether it stays on this phone. */
  marker?: Marker; priv?: boolean;
}
export interface ReceiptView { store: string; day: string }
/** `storeNames`: the Shops screen's name of each of the list's stores that is no chain, by key (storeDisplayNames). */
/** `shared`: the other members of the household when lists are shared (the footnote names them). */
export interface ListDetail { list: List; items: ItemView[]; receipts: ReceiptView[]; storeNames?: Record<string, string>; shared?: { others: string[] } }

/** The receipts that paid for this list's items, one row each, oldest first (the "From 2 receipts" line). */
async function receiptsOf(db: Db, listId: number): Promise<ReceiptView[]> {
  const rows = (await db.values<[string, string, string]>(sql`
    select distinct r.purchased_at, r.source, r.merchant from shopping_items s join receipt_items ri on ri.id = s.receipt_item_id join receipts r on r.id = ri.receipt_id
      where s.list_id = ${listId} order by r.purchased_at, r.id`)) as unknown as [string, string, string][];
  return rows.map(([at, source, merchant]) => ({ store: storeLabel(chainOf(source, merchant)), day: at.slice(0, 10) }));
}

export async function loadListDetail(db: Db, id: number): Promise<ListDetail | null> {
  const list = await getList(db, id);
  if (!list) return null;
  const rows = await db.select({ ...getTableColumns(shoppingItems), canonicalName: products.canonicalName, nameEn: products.nameEn, nameAr: products.nameAr, categoryKey: categories.key })
    .from(shoppingItems).leftJoin(products, eq(products.id, shoppingItems.productId))
    .leftJoin(subcategories, eq(subcategories.id, products.subcategoryId)).leftJoin(categories, eq(categories.id, subcategories.categoryId))
    .where(eq(shoppingItems.listId, id)).orderBy(asc(shoppingItems.sort), asc(shoppingItems.id));
  const bought = await lastBoughtByProduct(db, [...new Set(rows.flatMap((r) => (r.productId != null ? [r.productId] : [])))]);
  const days = rows.some((r) => r.plannedCents != null) ? await plannedDays(db, id) : {};
  const view = await shareView(db, 'listItem', rows.map((r) => r.id));
  const marks = view.marks;
  const items = rows.map<ItemView>((r) => {
    const b = r.productId != null ? bought.get(r.productId) : undefined;
    return {
      id: r.id, text: r.text, productId: r.productId, canonicalName: r.canonicalName, nameEn: r.nameEn, nameAr: r.nameAr, categoryKey: r.categoryKey,
      qty: r.qty, unit: r.unit, always: !!r.always, checked: !!r.checked, plannedStore: r.plannedStore, plannedCents: r.plannedCents, paidCents: r.paidCents,
      plannedSource: r.plannedSource, plannedDay: r.plannedCents != null ? days[r.id] ?? null : null,
      lastBought: b?.at.slice(0, 10) ?? null, lastStore: b ? storeShort(b.chain) : null,
      ...(marks.get(r.id)?.shared ? { marker: marks.get(r.id) } : {}), ...(marks.get(r.id)?.private ? { priv: true } : {}),
    };
  });
  const own = list.storeKeys.filter((k) => !priceStoreOf(k));
  const others = view.others;
  return {
    ...(others ? { shared: { others } } : {}),
    list, items, storeNames: await storeDisplayNames(db, own),
    receipts: items.some((i) => i.paidCents != null) ? await receiptsOf(db, id) : [],
  };
}
