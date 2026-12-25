import { eq, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { shareHousehold, shareMembers } from '@/data/schema';
import { cleanName, recolorMe, renameMe } from './members';
import { registry } from './carriers/registry';
import { getHousehold, keepName } from './repo';

/** The household's carrier choice. Only an enabled carrier the app implements can be stored. */
export async function setCarrier(db: Db, id: string): Promise<void> {
  if (!registry.carrierById(id)) throw new Error(`share: unknown carrier ${id}`);
  const h = await getHousehold(db);
  if (h) await db.update(shareHousehold).set({ carrier: id }).where(eq(shareHousehold.id, h.id));
}

/**
 * Sheet/ShareMember's Save. Me: a name and a colour that travel as records. Another member: only how this phone shows them
 * (they announce their own name and colour), written in one statement. An empty name changes nothing.
 */
export async function editMember(db: Db, v: { id: string; name: string; color: string; me: boolean }, now: Date): Promise<void> {
  if (!v.name.trim()) return;
  if (v.me) {
    await renameMe(db, v.name, now);
    await recolorMe(db, v.color, now);
  } else {
    await keepName(db, v.id);
    await db.update(shareMembers).set({ name: cleanName(v.name), color: v.color }).where(eq(shareMembers.id, v.id));
  }
}

/** What the switches' sub lines say they would share. */
export async function shareCounts(db: Db): Promise<{ list: number; wish: number }> {
  const [r] = (await db.values<[number, number]>(sql`select (select count(*) from shopping_lists), (select count(*) from wishlist)`)) as unknown as [number, number][];
  return { list: Number(r[0]), wish: Number(r[1]) };
}
