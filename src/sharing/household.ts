import { eq, isNull } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { shareHousehold, shareMembers, shoppingItems, shoppingLists, goals, purchases, tasks, wishlist } from '@/data/schema';
import { getSetting, setSetting } from '@/data/repos/settings';
import { deleteSecret, getSecret, setSecret } from '@/integrations/secrets/secureStore';
import { log } from '@/lib/log';
import config from '../../config/sharing.json';
import type { Carrier } from './carriers/types';
import { confirmationCode, newHouseholdKey, newMemberKeyPair, openKey, sealKey } from './crypto';
import { announceMember, announceRemoved, cleanName, MEMBER_ID } from './members';
import { addMember, clearHousehold, createHouseholdRow, getHousehold, randomHex, removeMemberRow } from './repo';

export class QrExpired extends Error {}
export class HouseholdFull extends Error {}

const COLORS = ['brand', 'vers', 'koffie', 'abonnementen', 'kleding', 'bezorgd']; // design tokens (brand, category hues) in slot order, one per member (maxMembers 6)
const INVITE = 'share.invite';
const PENDING = 'share.pending';
const PRIVATE = 'share.member.private';
const keyName = (gen: number) => `share.key.${gen}`;

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const enc = new TextEncoder();
const dec = new TextDecoder();

/** Every household key this phone holds, by generation (what decodeBatch needs). */
export async function loadKeys(db: Db): Promise<Map<number, Uint8Array>> {
  const h = await getHousehold(db);
  const out = new Map<number, Uint8Array>();
  for (let g = 1; h && g <= h.keyGen; g++) {
    const s = await getSecret(keyName(g));
    if (s) out.set(g, unb64(s));
  }
  return out;
}
async function myPrivate(): Promise<Uint8Array> {
  const s = await getSecret(PRIVATE);
  if (!s) throw new Error('share: no member key on this phone');
  return unb64(s);
}
const activeMembers = (db: Db) => db.select().from(shareMembers).where(isNull(shareMembers.removedAt));

export async function createHousehold(db: Db, name: string, myName: string, now: Date): Promise<{ householdId: string }> {
  if (await getHousehold(db)) throw new Error('share: already in a household');
  const kp = newMemberKeyPair();
  const memberId = randomHex(16);
  await setSecret(PRIVATE, b64(kp.privateKey));
  await setSecret(keyName(1), b64(newHouseholdKey()));
  const h = await createHouseholdRow(db, { name: cleanName(name), myMemberId: memberId, now });
  await addMember(db, { id: memberId, name: cleanName(myName), color: COLORS[0], publicKey: b64(kp.publicKey), joinedAt: now.toISOString() });
  return { householdId: h.id };
}

/** A single-use invite: a new one replaces the last. `code` is reserved for a typed fallback (none yet). */
export async function inviteCode(db: Db, now: Date): Promise<{ qrPayload: string; code: string | null; expiresAt: string }> {
  const h = await getHousehold(db);
  if (!h) throw new Error('share: no household');
  const me = (await db.select().from(shareMembers).where(eq(shareMembers.id, h.myMemberId)))[0];
  const nonce = b64(crypto.getRandomValues(new Uint8Array(16)));
  const expiresAt = new Date(now.getTime() + config.limits.qrTtlSeconds * 1000).toISOString();
  await setSetting(db, INVITE, { nonce, expiresAt });
  return { qrPayload: JSON.stringify({ householdId: h.id, inviterPublicKey: me.publicKey, nonce, expiresAt }), code: null, expiresAt };
}

// Pairing messages are unencrypted envelopes (kind 'pair'): public keys and sealed keys only, never a name or a household key in clear.
const pairMsg = (o: Record<string, unknown>) => enc.encode(JSON.stringify({ kind: 'pair', ...o }));
async function readMsg(carrier: Carrier, name: string): Promise<Record<string, any> | null> {
  try {
    const m = JSON.parse(dec.decode(await carrier.get(name)));
    return m && m.kind === 'pair' ? m : null;
  } catch { return null; }
}

export async function joinFromQr(db: Db, payload: string, myName: string, carrier: Carrier, now: Date): Promise<{ code: string }> {
  if (await getHousehold(db)) throw new Error('share: already in a household');
  let q: { householdId: string; inviterPublicKey: string; nonce: string; expiresAt: string };
  try { q = JSON.parse(payload); unb64(q.inviterPublicKey); unb64(q.nonce); } catch { throw new Error('share: not a Kompas invite'); }
  if (!(now.getTime() <= Date.parse(q.expiresAt))) throw new QrExpired();
  const kp = newMemberKeyPair();
  const memberId = randomHex(16);
  const name = cleanName(myName);
  await setSecret(PRIVATE, b64(kp.privateKey));
  await setSetting(db, PENDING, { householdId: q.householdId, inviterPublicKey: q.inviterPublicKey, memberId, ownPublicKey: b64(kp.publicKey) });
  await carrier.put(`pair-join-${q.householdId}-${memberId}`, pairMsg({ type: 'join', householdId: q.householdId, nonce: q.nonce, memberId, name, publicKey: b64(kp.publicKey) }));
  return { code: confirmationCode(unb64(q.inviterPublicKey), kp.publicKey) };
}

const PENDING_JOIN = 'share.pendingJoin';
type PendingJoin = { memberId: string; name: string; publicKey: string; file: string };

/**
 * Inviter side, step 1: reads the join message of the open invite and returns the code to show. Sends nothing secret and adds
 * nobody: the code is the only defence against a substituted public key, so the key is sealed only in `confirmJoin`.
 */
export async function pendingJoin(db: Db, carrier: Carrier, now: Date): Promise<{ code: string; pendingId: string; name: string } | null> {
  const h = await getHousehold(db);
  const invite = await getSetting<{ nonce: string; expiresAt: string } | null>(db, INVITE);
  if (!h || !invite || !(now.getTime() <= Date.parse(invite.expiresAt))) return null;
  const me = (await db.select().from(shareMembers).where(eq(shareMembers.id, h.myMemberId)))[0];
  for (const f of await carrier.list(`pair-join-${h.id}-`)) {
    const m = await readMsg(carrier, f.name);
    if (!m || m.type !== 'join' || m.householdId !== h.id || m.nonce !== invite.nonce || !MEMBER_ID.test(m.memberId)) continue;
    let theirPublic: Uint8Array;
    try { theirPublic = unb64(m.publicKey); } catch { continue; }
    if (theirPublic.length !== 32) continue;
    if ((await activeMembers(db)).length >= config.limits.maxMembers) throw new HouseholdFull();
    const name = cleanName(m.name);
    await setSetting(db, PENDING_JOIN, { memberId: m.memberId, name, publicKey: m.publicKey, file: f.name } satisfies PendingJoin);
    return { code: confirmationCode(unb64(me.publicKey), theirPublic), pendingId: m.memberId, name };
  }
  return null;
}

/** Inviter side, step 2: the owner tapped "codes match". Adds the member, posts the sealed key and announces them to the household. */
export async function confirmJoin(db: Db, pendingId: string, carrier: Carrier, now: Date): Promise<{ memberId: string }> {
  const h = await getHousehold(db);
  const p = await getSetting<PendingJoin | null>(db, PENDING_JOIN);
  const invite = await getSetting<{ nonce: string; expiresAt: string } | null>(db, INVITE);
  if (!h || !p || p.memberId !== pendingId || !invite) throw new Error('share: no such pending join');
  if (!(now.getTime() <= Date.parse(invite.expiresAt))) { await rejectJoin(db, pendingId, carrier); throw new QrExpired(); }
  const members = await activeMembers(db);
  if (members.length >= config.limits.maxMembers) throw new HouseholdFull();
  const me = members.find((x) => x.id === h.myMemberId)!;
  const key = (await loadKeys(db)).get(h.keyGen)!;
  const joiner = { id: p.memberId, name: p.name, color: COLORS[members.length % COLORS.length], publicKey: p.publicKey, joinedAt: now.toISOString() };
  const priv = await myPrivate();
  const theirPublic = unb64(p.publicKey);
  const roster = [...members, joiner].map(({ id, name, color, publicKey }) => ({ id, name, color, publicKey }));
  await addMember(db, joiner);
  await announceMember(db, joiner, now);
  await carrier.put(`pair-key-${h.id}-${joiner.id}-${h.keyGen}`, pairMsg({
    type: 'key', householdId: h.id, to: joiner.id, gen: h.keyGen, from: me.publicKey,
    sealed: b64(sealKey(key, theirPublic, priv)),
    meta: b64(sealKey(enc.encode(JSON.stringify({ name: h.name, roster })), theirPublic, priv)), // names travel sealed
  }));
  await setSetting(db, INVITE, null); // single use
  await setSetting(db, PENDING_JOIN, null);
  await carrier.remove?.(p.file);
  return { memberId: joiner.id };
}

/** The codes did not match (or the invite lapsed): nothing was sent, the invite is spent, the join message is deleted. */
export async function rejectJoin(db: Db, pendingId: string, carrier?: Carrier): Promise<void> {
  const p = await getSetting<PendingJoin | null>(db, PENDING_JOIN);
  if (!p || p.memberId !== pendingId) return;
  await setSetting(db, PENDING_JOIN, null);
  await setSetting(db, INVITE, null);
  await carrier?.remove?.(p.file);
}

type PendingPairing = { householdId: string; inviterPublicKey: string; memberId: string; ownPublicKey: string; answered?: boolean };

/**
 * Joiner side: the owner compared the six digits and said they match. Only then may the welcome (the sealed key) finish the join,
 * whenever it arrives (a file opened later, with the app closed). False when no pairing is pending.
 */
export async function answerJoin(db: Db): Promise<boolean> {
  const p = await getSetting<PendingPairing | null>(db, PENDING);
  if (!p) return false;
  await setSetting(db, PENDING, { ...p, answered: true });
  return true;
}

/** Joiner side: the welcome may have arrived. Finishes the join if the owner already answered Yes; otherwise nothing happens. */
export async function finishJoin(db: Db, carrier: Carrier, now: Date): Promise<boolean> {
  const p = await getSetting<PendingPairing | null>(db, PENDING);
  if (!p?.answered) return false;
  return confirmPairing(db, confirmationCode(unb64(p.inviterPublicKey), unb64(p.ownPublicKey)), carrier, now);
}

/** Joiner side: the owner saw different digits. Forgets the pairing; a welcome that arrives later joins nothing. */
export async function cancelJoin(db: Db, carrier: Carrier, now: Date): Promise<boolean> {
  return confirmPairing(db, '', carrier, now);
}

/** Joiner side: `code` is what the owner read off the inviter's screen. A wrong code forgets everything. */
export async function confirmPairing(db: Db, code: string, carrier: Carrier, now: Date): Promise<boolean> {
  const p = await getSetting<PendingPairing | null>(db, PENDING);
  if (!p) return false;
  const inviter = unb64(p.inviterPublicKey);
  if (code !== confirmationCode(inviter, unb64(p.ownPublicKey))) {
    await setSetting(db, PENDING, null);
    await deleteSecret(PRIVATE);
    return false;
  }
  const priv = await myPrivate();
  for (const f of await carrier.list(`pair-key-${p.householdId}-${p.memberId}-`)) {
    const m = await readMsg(carrier, f.name);
    if (!m || m.type !== 'key' || m.to !== p.memberId || m.householdId !== p.householdId || m.from !== p.inviterPublicKey || !Number.isInteger(m.gen) || m.gen < 1) continue;
    try {
      const key = openKey(unb64(m.sealed), inviter, priv);
      const meta = JSON.parse(dec.decode(openKey(unb64(m.meta), inviter, priv))) as { name: string; roster: { id: string; name: string; color: string; publicKey: string }[] };
      if (key.length !== 32) continue;
      await setSecret(keyName(m.gen), b64(key));
      await createHouseholdRow(db, { id: p.householdId, name: cleanName(meta.name), myMemberId: p.memberId, now, keyGen: m.gen });
      for (const r of meta.roster.slice(0, config.limits.maxMembers)) {
        if (MEMBER_ID.test(r.id)) await addMember(db, { id: r.id, name: cleanName(r.name), color: String(r.color), publicKey: String(r.publicKey), joinedAt: now.toISOString() });
      }
      await setSetting(db, PENDING, null);
      await carrier.remove?.(f.name);
      return true;
    } catch (e) { log.warn('share: pairing message refused', String(e)); }
  }
  return false; // right code but the key is not there yet: pairing stays open for another try
}

/** Rotation: a new K_h, keyGen + 1, sealed to each remaining member. The removed member keeps only the old keys. */
export async function removeMember(db: Db, memberId: string, carrier: Carrier, now: Date): Promise<void> {
  const h = await getHousehold(db);
  if (!h || memberId === h.myMemberId) throw new Error('share: cannot remove this member');
  await removeMemberRow(db, memberId, now);
  const gen = h.keyGen + 1;
  const key = newHouseholdKey();
  const priv = await myPrivate();
  const members = await activeMembers(db);
  const me = members.find((x) => x.id === h.myMemberId)!;
  await setSecret(keyName(gen), b64(key));
  await db.update(shareHousehold).set({ keyGen: gen }).where(eq(shareHousehold.id, h.id));
  await announceRemoved(db, memberId, now); // recorded under the new key generation: the removed phone cannot read it
  for (const m of members) {
    if (m.id === h.myMemberId) continue;
    await carrier.put(`pair-key-${h.id}-${m.id}-${gen}`, pairMsg({ type: 'key', householdId: h.id, to: m.id, gen, from: me.publicKey, sealed: b64(sealKey(key, unb64(m.publicKey), priv)) }));
  }
}

/** Members pick up keys sealed to them (after a rotation). Only a known, active member's key may seal one. Returns the new generation, if any. */
export async function collectKeys(db: Db, carrier: Carrier): Promise<number | null> {
  const h = await getHousehold(db);
  if (!h) return null;
  const members = await activeMembers(db);
  const priv = await myPrivate();
  let best = h.keyGen;
  for (const f of await carrier.list(`pair-key-${h.id}-${h.myMemberId}-`)) {
    const m = await readMsg(carrier, f.name);
    const from = members.find((x) => x.publicKey === m?.from);
    if (!m || m.type !== 'key' || m.to !== h.myMemberId || !from || !Number.isInteger(m.gen) || m.gen <= best) continue;
    try {
      const key = openKey(unb64(m.sealed), unb64(from.publicKey), priv);
      if (key.length !== 32) continue;
      await setSecret(keyName(m.gen), b64(key));
      best = m.gen;
    } catch (e) { log.warn('share: key message refused', String(e)); }
  }
  if (best === h.keyGen) return null;
  await db.update(shareHousehold).set({ keyGen: best }).where(eq(shareHousehold.id, h.id));
  return best;
}

/** Leaves: every share table, setting and key goes; the rows stay but lose their share ids (a later re-join starts clean). */
export async function leaveHousehold(db: Db, _now: Date): Promise<void> {
  await clearHousehold(db);
  for (const t of [wishlist, shoppingLists, shoppingItems, goals, purchases, tasks]) await db.update(t).set({ shareId: null });
}
