import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { goals, shareFields, shareLinks, shareMembers, shoppingItems, shoppingLists, tasks, wishlist, purchases } from '@/data/schema';
import { compareHlc, decodeHlc, type Hlc } from './hlc';
import { getHousehold, sharedTypes } from './repo';
import type { SharedType } from './records';

/** What a row shows of the household: who added it, ticked it or last changed it (`kind`), and the lock when it is Private. */
export interface Marker { shared: boolean; private: boolean; kind: 'added' | 'ticked' | 'changed' | null; author: string | null; hue: string | null; at: string | null }
export const NO_MARKER: Marker = { shared: false, private: false, kind: null, author: null, hue: null, at: null };

type Switchable = Exclude<SharedType, 'member'>;
/** Where each type keeps its Private flag. A to-do has one only when the owner typed it (a mail to-do never travels). */
const FLAGS = {
  list: shoppingLists, listItem: shoppingItems, wish: wishlist, purchase: purchases, goal: goals, task: tasks,
} as const;
const switchOf = (t: SharedType): SharedType => (t === 'listItem' ? 'list' : t);
const CHUNK = 500;
const BURST_MS = 5000; // a creation writes its fields in one burst: later than this is a change

/** The Private flag of a type's rows: the column on `ids`, false for a to-do that came from mail. */
async function flagged(db: Db, type: Switchable, ids: number[]): Promise<Set<number>> {
  const t = FLAGS[type] as typeof wishlist;
  const rows = await db.select({ id: t.id, p: t.private, ...(type === 'task' ? { s: tasks.source } : {}) }).from(t).where(inArray(t.id, ids));
  return new Set(rows.filter((r) => r.p === 1 && (type !== 'task' || (r as { s?: string }).s === 'manual')).map((r) => r.id));
}

/** Markers for many rows at once (a screen asks once, never per row): one statement each for links, flags, clocks and members. */
export async function markersFor(db: Db, type: Switchable, ids: number[]): Promise<Map<number, Marker>> {
  const out = new Map<number, Marker>(ids.map((i) => [i, NO_MARKER]));
  if (!ids.length || !(await getHousehold(db)) || !(await sharedTypes(db)).has(switchOf(type) as SharedType)) return out;
  const members = new Map((await db.select({ id: shareMembers.id, name: shareMembers.name, color: shareMembers.color }).from(shareMembers)).map((m) => [m.id, m]));
  for (let i = 0; i < ids.length; i += CHUNK) {
    const part = ids.slice(i, i + CHUNK);
    const priv = await flagged(db, type, part);
    const links = await db.select({ localId: shareLinks.localId, shareId: shareLinks.shareId }).from(shareLinks)
      .where(and(eq(shareLinks.entityType, type), inArray(shareLinks.localId, part), isNull(shareLinks.deletedHlc)));
    const clocks = links.length ? await db.select().from(shareFields).where(inArray(shareFields.shareId, links.map((l) => l.shareId))) : [];
    const byShare = new Map<string, Array<{ field: string; hlc: Hlc }>>();
    for (const f of clocks) byShare.set(f.shareId, [...(byShare.get(f.shareId) ?? []), { field: f.field, hlc: decodeHlc(f.hlc) }]);
    for (const id of part) if (priv.has(id)) out.set(id, { ...NO_MARKER, private: true });
    for (const l of links) {
      if (priv.has(l.localId)) continue;
      const fields = (byShare.get(l.shareId) ?? []).filter((f) => f.field !== '_deleted');
      const created = fields.find((f) => f.field === '_created');
      const newest = fields.reduce<(typeof fields)[number] | null>((a, f) => (!a || compareHlc(f.hlc, a.hlc) > 0 ? f : a), null);
      if (!newest) { out.set(l.localId, { ...NO_MARKER, shared: true }); continue; }
      const added = !!created && newest.hlc.wall - created.hlc.wall <= BURST_MS;
      const by = added ? created!.hlc : newest.hlc;
      const who = members.get(by.member);
      const ticked = !added && type === 'listItem' && (newest.field === 'checked' || newest.field === 'checkedAt');
      out.set(l.localId, { shared: true, private: false, kind: added ? 'added' : ticked ? 'ticked' : 'changed', author: who?.name ?? null, hue: who?.color ?? null, at: new Date(by.wall).toISOString() });
    }
  }
  return out;
}

export async function sharedMarker(db: Db, type: Switchable, localId: number): Promise<Marker> {
  return (await markersFor(db, type, [localId])).get(localId) ?? NO_MARKER;
}
