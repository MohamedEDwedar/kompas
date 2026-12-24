import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { categories } from '../schema';

/** The category's id for a taxonomy key, or null when the row is missing (callers decide what a missing row means). */
export async function categoryIdByKey(db: Db, key: string): Promise<number | null> {
  const [row] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, key));
  return row?.id ?? null;
}

export interface CategoryInfo { id: number; key: string; name: string; kind: string }

/** Every category, for a caller that needs them more than once in one query (the Money hooks). */
export async function categoryRows(db: Db): Promise<CategoryInfo[]> {
  return db.select({ id: categories.id, key: categories.key, name: categories.name, kind: categories.kind }).from(categories);
}

/** Stored category names by key: what a row calls the category of a shop or a product. */
export const namesOf = (rows: CategoryInfo[]): Record<string, string> => Object.fromEntries(rows.map((r) => [r.key, r.name]));

export async function categoryNames(db: Db): Promise<Record<string, string>> {
  return namesOf(await categoryRows(db));
}
