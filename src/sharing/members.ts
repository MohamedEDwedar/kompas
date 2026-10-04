import { eq } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { shareMembers } from '@/data/schema';
import { emitRecords } from './record';
import { addMember, getHousehold, removeMemberRow } from './repo';

type Member = typeof shareMembers.$inferSelect;
export const MEMBER_ID = /^[0-9a-f]{32}$/; // also the share id of the member's records
export const cleanName = (s: unknown): string => String(s ?? '').trim().slice(0, 40) || 'Member';
const validKey = (s: unknown): s is string => {
  try { return typeof s === 'string' && atob(s).length === 32; } catch { return false; }
};

/** Members are not a switchable type: the roster always travels. Only name, color and the public key (MEMBER_FIELDS). */
async function emit(db: Db, memberId: string, writes: Array<[string, unknown]>, now: Date): Promise<void> {
  const h = await getHousehold(db);
  if (h) await emitRecords(db, h, 'member', memberId, writes, now);
}

/** After a join: every other member learns the new member from the next batch. */
export const announceMember = (db: Db, m: Pick<Member, 'id' | 'name' | 'color' | 'publicKey'>, now: Date) =>
  emit(db, m.id, [['_created', true], ['name', m.name], ['color', m.color], ['publicKey', m.publicKey]], now);

export const announceRemoved = (db: Db, memberId: string, now: Date) => emit(db, memberId, [['_deleted', true]], now);

/** A member renames themselves: the local row and one record. */
export async function renameMe(db: Db, name: string, now: Date): Promise<void> {
  const h = await getHousehold(db);
  if (!h) return;
  const clean = cleanName(name);
  await db.update(shareMembers).set({ name: clean }).where(eq(shareMembers.id, h.myMemberId));
  await emit(db, h.myMemberId, [['name', clean]], now);
}

/** A received member change. Unknown members need a valid public key to be added; the local row's key is never replaced. */
export async function applyMemberFields(db: Db, id: string, f: Record<string, unknown>, now: Date): Promise<void> {
  if (!MEMBER_ID.test(id)) return;
  const have = (await db.select().from(shareMembers).where(eq(shareMembers.id, id)).limit(1))[0];
  if (have) {
    const set: Partial<Member> = {};
    if (typeof f.name === 'string') set.name = cleanName(f.name);
    if (typeof f.color === 'string') set.color = f.color.slice(0, 20);
    if (Object.keys(set).length) await db.update(shareMembers).set(set).where(eq(shareMembers.id, id));
    return;
  }
  if (!validKey(f.publicKey)) return;
  await addMember(db, { id, name: cleanName(f.name), color: typeof f.color === 'string' ? f.color.slice(0, 20) : 'vers', publicKey: f.publicKey, joinedAt: now.toISOString() });
}

export const applyMemberRemoved = (db: Db, id: string, now: Date) => removeMemberRow(db, id, now);
