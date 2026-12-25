import { and, asc, count, eq, gte, isNotNull, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { categories, productAliases, products, receiptItems, receipts, subcategories } from '../schema';
import type { PricedLine } from '@/engine/basket';
import { countSameNameNorm } from './receipts';
import { getClock } from '@/lib/clock';
import { addDays } from '@/lib/dateMath';
import { allDescriptors, descriptorOf } from '@/integrations/receipts/descriptors';

export type Unit = 'kg' | 'l' | 'pc';
export interface ProductRow { id: number; canonicalName: string; subcategoryId: number; unit: Unit | null }

// The product tree (build spec §26.1): receipt item names (normalised) → canonical products → subcategories.

export async function findAlias(db: Db, nameNorm: string): Promise<{ productId: number; subcategoryId: number; canonicalName: string; source: 'llm' | 'manual' } | null> {
  const [row] = await db
    .select({ productId: products.id, subcategoryId: products.subcategoryId, canonicalName: products.canonicalName, source: productAliases.source })
    .from(productAliases)
    .innerJoin(products, eq(products.id, productAliases.productId))
    .where(eq(productAliases.nameNorm, nameNorm));
  return row ?? null;
}

/** findAlias for many names in one read: normalised name → its product. */
export async function findAliases(db: Db, nameNorms: string[]): Promise<Map<string, { productId: number; subcategoryId: number; canonicalName: string }>> {
  if (!nameNorms.length) return new Map();
  const rows = await db
    .select({ nameNorm: productAliases.nameNorm, productId: products.id, subcategoryId: products.subcategoryId, canonicalName: products.canonicalName })
    .from(productAliases)
    .innerJoin(products, eq(products.id, productAliases.productId))
    .where(sql`${productAliases.nameNorm} IN (SELECT value FROM json_each(${JSON.stringify(nameNorms)}))`);
  return new Map(rows.map((r) => [r.nameNorm, r]));
}

export async function listProducts(db: Db, subcategoryId?: number): Promise<ProductRow[]> {
  const q = db.select({ id: products.id, canonicalName: products.canonicalName, subcategoryId: products.subcategoryId, unit: products.unit }).from(products);
  return subcategoryId == null ? q : q.where(eq(products.subcategoryId, subcategoryId));
}

/** The product's id, created when new; an existing product keeps its subcategory and unit. */
export async function upsertProduct(db: Db, canonicalName: string, subcategoryId: number, unit: Unit | null): Promise<number> {
  const [row] = await db.insert(products).values({ canonicalName, subcategoryId, unit, createdAt: getClock()().toISOString() }).onConflictDoNothing().returning({ id: products.id });
  if (row) return row.id;
  const [have] = await db.select({ id: products.id }).from(products).where(eq(products.canonicalName, canonicalName));
  return have.id;
}

/** An `llm` alias never replaces an existing one; a `manual` alias always does (§27.6). */
export async function upsertAlias(db: Db, nameNorm: string, productId: number, store: string | null, source: 'llm' | 'manual'): Promise<void> {
  const insert = db.insert(productAliases).values({ nameNorm, productId, store, source });
  await (source === 'manual' ? insert.onConflictDoUpdate({ target: productAliases.nameNorm, set: { productId, store, source } }) : insert.onConflictDoNothing());
}

export async function subcategoryByName(db: Db, categoryKey: string, name: string): Promise<number | null> {
  const [row] = await db
    .select({ id: subcategories.id })
    .from(subcategories)
    .innerJoin(categories, eq(categories.id, subcategories.categoryId))
    .where(and(eq(categories.key, categoryKey), eq(subcategories.name, name)));
  return row?.id ?? null;
}

/** What Sheet/ItemEdit shows for one receipt line: its subcategory, its product's alias count and how
 *  many other items share its normalised name (a correction applies to them too). */
export async function itemEditContext(db: Db, itemId: number): Promise<{ subcategory: string | null; aliasCount: number; sameName: number }> {
  const [item] = await db
    .select({ productId: receiptItems.productId, subcategory: subcategories.name })
    .from(receiptItems)
    .leftJoin(subcategories, eq(subcategories.id, receiptItems.subcategoryId))
    .where(eq(receiptItems.id, itemId));
  if (!item) return { subcategory: null, aliasCount: 0, sameName: 0 };
  const [aliases] = item.productId == null ? [{ n: 0 }] : await db.select({ n: count() }).from(productAliases).where(eq(productAliases.productId, item.productId));
  return { subcategory: item.subcategory, aliasCount: aliases?.n ?? 0, sameName: await countSameNameNorm(db, itemId) };
}

// Phase 9 (F27): the chain a receipt belongs to — the store source, or a photographed receipt's merchant when it
// names a chain — so one shop's prices compare across Lidl Plus, a photo of a Lidl receipt and so on.
// Every known adapter counts, enabled or not: stored receipts of a disabled store keep their chain. Static config.
const CHAINS = allDescriptors().filter((d) => d.chain).map((d) => ({ id: d.id, ...d.chain! }));
export function chainOf(source: string, merchant: string): string {
  if (CHAINS.some((c) => c.id === source)) return source;
  return CHAINS.find((c) => c.pattern.test(merchant))?.id ?? merchant.trim();
}
export const storeLabel = (store: string): string => descriptorOf(store)?.chain?.label ?? store;

/**
 * The priced lines of the `limit` products bought most often since `since` (the staples, basket.ts's staples()): the
 * counting happens in SQL, and only those products' lines come back (~500 of the year's ~4 000). basketCompare over
 * them gives what it gives over every line: a store without a staple line is below any coverage anyway.
 */
export async function listStapleLines(db: Db, since: string, limit = 30): Promise<PricedLine[]> {
  // CROSS JOIN fixes the order: the year's receipts by date first (the planner otherwise walks every line by product).
  const top = (await db.values<[number]>(sql`select ri.product_id from receipts r cross join receipt_items ri on ri.receipt_id = r.id
    where ri.product_id is not null and r.purchased_at >= ${since}
    group by ri.product_id order by count(*) desc, ri.product_id limit ${limit}`)) as unknown as [number][];
  if (!top.length) return [];
  type V = [number, string, string, string, number, number | null, string | null, number, number];
  const rows = (await db.values<V>(sql`select ri.product_id, r.source, r.merchant, substr(r.purchased_at, 1, 10), ri.qty, ri.quantity_norm, ri.unit_norm, ri.line_total_cents, ri.discount_cents
    from receipt_items ri join receipts r on r.id = ri.receipt_id
    where ri.product_id in (${sql.join(top.map(([id]) => sql`${id}`), sql`, `)}) and r.purchased_at >= ${since}
    order by r.purchased_at, ri.id`)) as unknown as V[];
  return rows.map(([productId, source, merchant, date, qty, quantityNorm, unitNorm, lineTotalCents, discountCents]) => ({ productId, store: chainOf(source, merchant), date, qty, quantityNorm, unitNorm: (unitNorm as PricedLine['unitNorm']) ?? null, lineTotalCents, discountCents }));
}

export interface PaidLine { chain: string; name: string; qty: number; lineTotalCents: number; quantityNorm: number | null; unitNorm: Unit | null; at: string }
/** What was paid for a product, by its canonical name or by a printed name, from one day to another (yyyy-MM-dd, both included): the
 * newest line first. A refund, a free line and a line without a quantity are no price, nor is a line Kompas doubts: a guessed product
 * (needs_review) or a receipt with a check note (it does not add up, or its date cannot be right). `lineTotalCents` is before the discount. */
export async function paidLines(db: Db, by: { product: string } | { nameNorm: string }, days: { from: string; to: string }): Promise<PaidLine[]> {
  // name_norm has a partial index (name_norm <> ''), which SQLite uses only when the statement says the same.
  const which = 'product' in by ? sql`ri.product_id = (select id from products where canonical_name = ${by.product})` : sql`ri.name_norm <> '' and ri.name_norm = ${by.nameNorm}`;
  type V = [string, string, string, number, number, number | null, string | null, string];
  const rows = (await db.values<V>(sql`select r.source, r.merchant, ri.name, ri.qty, ri.line_total_cents, ri.quantity_norm, ri.unit_norm, r.purchased_at
    from receipt_items ri join receipts r on r.id = ri.receipt_id
    where ${which} and r.purchased_at >= ${days.from} and r.purchased_at < ${addDays(days.to, 1)} and ri.qty > 0 and ri.line_total_cents > 0
      and ri.needs_review = 0 and r.check_note is null
    order by r.purchased_at desc, ri.id desc`)) as unknown as V[];
  return rows.map(([source, merchant, name, qty, lineTotalCents, quantityNorm, unitNorm, at]) => ({ chain: chainOf(source, merchant), name, qty, lineTotalCents, quantityNorm, unitNorm: (unitNorm as Unit | null) ?? null, at }));
}

/** Receipt lines with a product, bought on or after `since` (yyyy-MM-dd), oldest first. */
// Test seam (no production caller): the perf and priced-lines tests pin its query.
export async function listPricedLines(db: Db, since: string): Promise<PricedLine[]> {
  // Performance A: a range on purchased_at (receipts_purchased_at_idx; a timestamp is >= its own day) instead of
  // substr() over every line, read as value rows.
  type V = [number, string, string, string, number, number | null, string | null, number, number];
  const rows = (await db.values<V>(sql`select ri.product_id, r.source, r.merchant, substr(r.purchased_at, 1, 10), ri.qty, ri.quantity_norm, ri.unit_norm, ri.line_total_cents, ri.discount_cents
    from receipt_items ri join receipts r on r.id = ri.receipt_id
    where ri.product_id is not null and r.purchased_at >= ${since}
    order by r.purchased_at, ri.id`)) as unknown as V[];
  return rows.map(([productId, source, merchant, date, qty, quantityNorm, unitNorm, lineTotalCents, discountCents]) => ({ productId, store: chainOf(source, merchant), date, qty, quantityNorm, unitNorm: (unitNorm as PricedLine['unitNorm']) ?? null, lineTotalCents, discountCents }));
}
