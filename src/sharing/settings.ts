import { eq, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { shareHousehold, shareMembers } from '@/data/schema';
import { cleanName, recolorMe, renameMe } from './members';
import { registry } from './carriers/registry';
import { getHousehold, LISTS_ONE_BY_ONE } from './repo';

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
    await db.update(shareMembers).set({ name: cleanName(v.name), color: v.color }).where(eq(shareMembers.id, v.id));
  }
}

/** What the switches' sub lines say they would share. `one`: the lists that are shared one at a time (P-8), null when the switch is about all of them. */
export async function shareCounts(db: Db): Promise<{ list: number; wish: number; one: number | null }> {
  const [r] = (await db.values<[number, number, number | null]>(sql`select (select count(*) from shopping_lists), (select count(*) from wishlist),
    case when exists (select 1 from settings where key = ${LISTS_ONE_BY_ONE} and value = 'true') then (select count(*) from shopping_lists where private = 0 and status = 'open') end`)) as unknown as [number, number, number | null][];
  return { list: Number(r[0]), wish: Number(r[1]), one: r[2] == null ? null : Number(r[2]) };
}
