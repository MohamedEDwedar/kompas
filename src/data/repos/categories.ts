import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { categories } from '../schema';

/** The category's id for a taxonomy key, or null when the row is missing (callers decide what a missing row means). */
export async function categoryIdByKey(db: Db, key: string): Promise<number | null> {
  const [row] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, key));
  return row?.id ?? null;
}
