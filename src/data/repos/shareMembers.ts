import { count, isNull } from 'drizzle-orm';
import type { Db } from '../db';
import { shareMembers } from '../schema';

/** Household members still in the share. */
export async function countActiveShareMembers(db: Db): Promise<number> {
  const [r] = await db.select({ n: count() }).from(shareMembers).where(isNull(shareMembers.removedAt));
  return r?.n ?? 0;
}
