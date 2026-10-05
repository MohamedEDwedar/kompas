import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { decodeHlc, type Hlc } from './hlc';
import { switchOf, type SharedType } from './records';

/** What a row shows of the household: who added it, ticked it or last changed it (`kind`), and the lock when it is Private. */
export interface Marker {
  shared: boolean; private: boolean; kind: 'added' | 'ticked' | 'changed' | null; author: string | null; hue: string | null; at: string | null;
  /** Who made the row and who changed it last (Sheet/ShareItem's two lines); null when this phone has no clock for it. */
  first: Stamp | null; last: Stamp | null;
}
export interface Stamp { author: string | null; at: string }
export const NO_MARKER: Marker = { shared: false, private: false, kind: null, author: null, hue: null, at: null, first: null, last: null };

type Switchable = Exclude<SharedType, 'member' | 'split' | 'settle'>; // split and settle have no switch and no marker
/** Where each type keeps its Private flag. A to-do has one only when the owner typed it (a mail to-do never travels). */
const TABLE = { list: 'shopping_lists', listItem: 'shopping_items', wish: 'wishlist', purchase: 'purchases', receipt: 'receipts', goal: 'goals', task: 'tasks' } as const;
const CHUNK = 500;
const BURST_MS = 5000; // a creation writes its fields in one burst: later than this is a change

/** What one screen needs of the household for a type's rows: their markers, and the other members' names (null: not shared). */
export interface ShareView { marks: Map<number, Marker>; others: string[] | null }

/**
 * ONE statement however many rows the screen shows (AGENTS §7), and one when there is no household: it returns the household with its
 * switches, the roster, and per row its Private flag, share id and newest and first clocks (a union of three row kinds).
 * More than CHUNK rows add one statement per further chunk.
 */
export async function shareView(db: Db, type: Switchable, ids: number[]): Promise<ShareView> {
  const out: ShareView = { marks: new Map(ids.map((i) => [i, NO_MARKER])), others: null };
  const table = sql.raw(TABLE[type]);
  const priv = sql.raw(type === 'task' ? "(t.private = 1 and t.source = 'manual')" : '(t.private = 1)');
  const checked = sql.raw(type === 'listItem' ? 't.checked' : '0');
  // The newest clock and its field are separate columns (a member id may hold any character, so no text is cut apart); `checked` tells a tick from an un-tick.
  const rowsOf = (part: number[]): SQL => sql`select 'r', t.id, ${priv}, l.share_id, l.deleted_hlc,
      (select f.hlc from share_fields f where f.share_id = l.share_id and f.field <> '_deleted' order by f.hlc desc limit 1),
      (select f.field from share_fields f where f.share_id = l.share_id and f.field <> '_deleted' order by f.hlc desc limit 1),
      (select f.hlc from share_fields f where f.share_id = l.share_id and f.field = '_created'),
      ${checked}
    from ${table} t left join share_links l on l.entity_type = ${type} and l.local_id = t.id where t.id in (${sql.join(part.map((i) => sql`${i}`), sql`, `)})`;
  let members = new Map<string, { name: string; color: string }>();
  let me = '';
  const rows: unknown[][] = [];
  for (let i = 0; i < Math.max(ids.length, 1); i += CHUNK) {
    const part = ids.slice(i, i + CHUNK);
    const first = i === 0;
    const parts: SQL[] = [];
    if (first) parts.push(sql`select 'h', h.my_member_id, (select value from settings where key = 'share.types'), null, null, null, null, null, null from share_household h`,
      sql`select 'm', id, name, color, removed_at, joined_at, null, null, null from share_members`);
    if (part.length) parts.push(rowsOf(part));
    if (!parts.length) break;
    const got = (await db.values<unknown[]>(sql.join(parts, sql` union all `))) as unknown as unknown[][];
    if (first && !got.some((r) => r[0] === 'h')) return out; // no household: that was the one statement
    rows.push(...got);
    if (first) {
      const h = got.find((r) => r[0] === 'h')!;
      me = String(h[1]);
      let on: string[] = [];
      try { on = JSON.parse(String(h[2] ?? '[]')) as string[]; } catch { on = []; }
      if (!on.includes(switchOf(type))) return out;
      const roster = got.filter((r) => r[0] === 'm');
      members = new Map(roster.map((r) => [String(r[1]), { name: String(r[2]), color: String(r[3]) }]));
      out.others = roster.filter((r) => r[4] == null && r[1] !== me).sort((a, b) => String(a[5]).localeCompare(String(b[5])) || String(a[1]).localeCompare(String(b[1]))).map((r) => String(r[2]));
    }
  }
  const stamp = (h: Hlc): Stamp => ({ author: members.get(h.member)?.name ?? null, at: new Date(h.wall).toISOString() });
  for (const r of rows.filter((x) => x[0] === 'r')) {
    const id = Number(r[1]);
    if (r[2] === 1) { out.marks.set(id, { ...NO_MARKER, private: true }); continue; }
    if (r[3] == null || r[4] != null) continue; // never shared, or deleted
    if (r[5] == null) { out.marks.set(id, { ...NO_MARKER, shared: true }); continue; }
    const field = String(r[6]);
    const newest = decodeHlc(String(r[5]));
    const created = r[7] != null ? decodeHlc(String(r[7])) : null;
    const added = !!created && newest.wall - created.wall <= BURST_MS;
    const by = added ? created! : newest;
    const who = members.get(by.member);
    const ticked = !added && type === 'listItem' && r[8] === 1 && (field === 'checked' || field === 'checkedAt');
    out.marks.set(id, { shared: true, private: false, kind: added ? 'added' : ticked ? 'ticked' : 'changed', author: who?.name ?? null, hue: who?.color ?? null, at: new Date(by.wall).toISOString(), first: created ? stamp(created) : null, last: stamp(newest) });
  }
  return out;
}

export async function markersFor(db: Db, type: Switchable, ids: number[]): Promise<Map<number, Marker>> {
  return (await shareView(db, type, ids)).marks;
}

export async function sharedMarker(db: Db, type: Switchable, localId: number): Promise<Marker> {
  return (await markersFor(db, type, [localId])).get(localId) ?? NO_MARKER;
}

/** The other members' names (oldest first) when the household shares `type`, else null. */
export async function sharedWith(db: Db, type: Switchable): Promise<string[] | null> {
  return (await shareView(db, type, [])).others;
}
