import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { eq, isNull } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { shareMembers } from '@/data/schema';
import config from '../../config/sharing.json';
import { emitRecords } from './record';
import type { ChangeRecord } from './records';
import { addMember, getHousehold, keepName, removeMemberRow } from './repo';

type Member = typeof shareMembers.$inferSelect;
/** Design tokens (brand, category hues) in slot order, one per member (maxMembers 6). A received colour must be one of these. */
export const COLORS = ['brand', 'vers', CATEGORY_KEY.coffee, CATEGORY_KEY.subscriptions, CATEGORY_KEY.clothing, CATEGORY_KEY.delivery];
export const validColor = (s: unknown): s is string => typeof s === 'string' && COLORS.includes(s);
export const MEMBER_ID = /^[0-9a-f]{32}$/; // also the share id of the member's records
/** What a member with no name is called until they set one. */
export const UNNAMED = 'Member';
export const cleanName = (s: unknown): string => String(s ?? '').trim().slice(0, 40) || UNNAMED;
/** A member's shared income for splitting: null (not shared) or whole cents, 0 to 1 000 000.00. */
export const validIncome = (v: unknown): v is number | null => v === null || (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= 100_000_000);
/** When a member joined, as every phone must read it (a split's past is shared out by it): an ISO instant, never in the future; anything else is `now`. */
export const validJoinedAt = (v: unknown, now: Date): string => {
  const t = typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isFinite(t) && t <= now.getTime() ? new Date(t).toISOString() : now.toISOString();
};
export const validKey = (s: unknown): s is string => {
  try { return typeof s === 'string' && atob(s).length === 32; } catch { return false; }
};

/** Members are not a switchable type: the roster always travels. Only name, color and the public key (MEMBER_FIELDS). */
async function emit(db: Db, memberId: string, writes: Array<[string, unknown]>, now: Date): Promise<void> {
  const h = await getHousehold(db);
  if (h) await emitRecords(db, h, 'member', memberId, writes, now);
}

/** I pick a new colour: the local row and one record. */
export async function recolorMe(db: Db, hue: string, now: Date): Promise<void> {
  if (!validColor(hue)) throw new Error('share: unknown colour');
  const h = await getHousehold(db);
  if (!h) return;
  await db.update(shareMembers).set({ color: hue }).where(eq(shareMembers.id, h.myMemberId));
  await emit(db, h.myMemberId, [['color', hue]], now);
}

/** After a join: every other member learns the new member from the next batch. */
export const announceMember = (db: Db, m: Pick<Member, 'id' | 'name' | 'color' | 'publicKey' | 'joinedAt'>, now: Date) =>
  emit(db, m.id, [['_created', true], ['name', m.name], ['color', m.color], ['publicKey', m.publicKey], ['joinedAt', m.joinedAt]], now);

export const announceRemoved = (db: Db, memberId: string, now: Date) => emit(db, memberId, [['_deleted', true]], now);

/** A member renames themselves: the local row and one record. */
export async function renameMe(db: Db, name: string, now: Date): Promise<void> {
  const h = await getHousehold(db);
  if (!h) return;
  const clean = cleanName(name);
  await keepName(db, h.myMemberId);
  await db.update(shareMembers).set({ name: clean }).where(eq(shareMembers.id, h.myMemberId));
  await emit(db, h.myMemberId, [['name', clean]], now);
}

/**
 * Which received member records may apply (records are self-declared, so authorship is checked here): an existing member's name and
 * colour only from that member; a removal only for someone else's id, by the member themself (leaving) or, after a key rotation
 * (keyGen >= 2: a removal always rotates), by an active member; never a removal of this phone's own member. A record about an unknown
 * member is the announcement made when they joined.
 */
export async function vetMemberRecords(db: Db, myId: string, rs: ChangeRecord[]): Promise<ChangeRecord[]> {
  if (!rs.some((r) => r.entity.type === 'member')) return rs;
  const rows = await db.select({ id: shareMembers.id, removedAt: shareMembers.removedAt }).from(shareMembers);
  const known = new Set(rows.map((m) => m.id));
  const active = new Set(rows.filter((m) => !m.removedAt).map((m) => m.id));
  return rs.filter((r) => {
    if (r.entity.type !== 'member') return true;
    const target = r.entity.shareId, self = r.author === target;
    if (r.field === '_deleted') return target !== myId && (self || (r.keyGen >= 2 && active.has(r.author)));
    if (r.field === 'splitIncomeCents') return self && validIncome(r.value); // only from its own member, never forged
    return !known.has(target) || (self && (r.field === 'name' || r.field === 'color'));
  });
}

/** A received member change (already vetted). Unknown members need a valid public key to be added; the local row's key is never replaced. */
export async function applyMemberFields(db: Db, id: string, f: Record<string, unknown>, now: Date): Promise<void> {
  if (!MEMBER_ID.test(id)) return;
  const have = (await db.select().from(shareMembers).where(eq(shareMembers.id, id)).limit(1))[0];
  if (have) {
    const set: Partial<Member> = {};
    if (typeof f.name === 'string') { await keepName(db, id); set.name = cleanName(f.name); }
    if (validColor(f.color)) set.color = f.color;
    if ('splitIncomeCents' in f && validIncome(f.splitIncomeCents)) set.splitIncomeCents = f.splitIncomeCents;
    if (Object.keys(set).length) await db.update(shareMembers).set(set).where(eq(shareMembers.id, id));
    return;
  }
  if (!validKey(f.publicKey)) return;
  if ((await db.select({ id: shareMembers.id }).from(shareMembers).where(isNull(shareMembers.removedAt))).length >= config.limits.maxMembers) return;
  await addMember(db, { id, name: cleanName(f.name), color: validColor(f.color) ? f.color : 'vers', publicKey: f.publicKey, joinedAt: validJoinedAt(f.joinedAt, now), splitIncomeCents: validIncome(f.splitIncomeCents) ? (f.splitIncomeCents as number | null) : null });
}

export const applyMemberRemoved = (db: Db, id: string, now: Date) => removeMemberRow(db, id, now);
