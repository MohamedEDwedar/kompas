import { count, isNull } from 'drizzle-orm';
import type { Db } from '../db';
import { shareMembers } from '../schema';

/** Household members still in the share. */
export async function countActiveShareMembers(db: Db): Promise<number> {
  const [r] = await db.select({ n: count() }).from(shareMembers).where(isNull(shareMembers.removedAt));
  return r?.n ?? 0;
}

/** The names of everybody who is or was in the household: who left is still a person whose name stays on the phone. */
export async function memberNames(db: Db): Promise<string[]> {
  return (await db.select({ name: shareMembers.name }).from(shareMembers)).map((r) => r.name);
}
