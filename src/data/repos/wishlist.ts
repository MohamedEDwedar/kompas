import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { categories, wishlist } from '../schema';

export interface WishlistRow {
  id: number;
  label: string;
  amountCents: number;
  categoryKey: string | null;
  decideAfter: string;
  status: 'parked' | 'bought' | 'dropped';
}

export async function listWishlist(db: Db): Promise<WishlistRow[]> {
  const rows = await db
    .select({ id: wishlist.id, label: wishlist.label, amountCents: wishlist.amountCents, decideAfter: wishlist.decideAfter, status: wishlist.status, categoryKey: categories.key })
    .from(wishlist)
    .leftJoin(categories, eq(wishlist.categoryId, categories.id));
  return rows.map((w) => ({ ...w, categoryKey: w.categoryKey ?? null }));
}
