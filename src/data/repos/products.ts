import { and, count, eq } from 'drizzle-orm';
import type { Db } from '../db';
import { categories, productAliases, products, receiptItems, subcategories } from '../schema';
import { countSameNameNorm } from './receipts';
import { getClock } from '@/lib/clock';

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
