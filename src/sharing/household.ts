import { eq, isNull, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { shareHousehold, shareMembers, shareOutbox, shoppingItems, shoppingLists, goals, purchases, tasks, wishlist } from '@/data/schema';
import { getSetting, setSetting } from '@/data/repos/settings';
import { secretStore } from '@/integrations/secrets/registry';
import { secretKey } from '@/integrations/secrets/keys';
import { log, safeErr } from '@/lib/log';
import config from '../../config/sharing.json';
import type { Carrier } from './carriers/types';
import { confirmationCode, joinMac, newHouseholdKey, newMemberKeyPair, openKey, sealContext, sealKey } from './crypto';
import { encodeBatch } from './batch';
import { clockName, writeSnapshotNow } from './compact';
import { announceMember, announceRemoved, cleanName, COLORS, MEMBER_ID, validColor, validJoinedAt, validKey } from './members';
import { addMember, clearHousehold, createHouseholdRow, getHousehold, MAX_KEY_GENS, randomHex, removeMemberRow } from './repo';

export class QrExpired extends Error {}
export class HouseholdFull extends Error {}

const INVITE = 'share.invite';
const PENDING = 'share.pending';
const PRIVATE = secretKey.sharePrivate;
const keyName = secretKey.shareKey;

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const macEqual = (a: string, b: string) => a.length === b.length && Array.from(a).reduce((d, ch, i) => d | (ch.charCodeAt(0) ^ b.charCodeAt(i)), 0) === 0;
const enc = new TextEncoder();
const dec = new TextDecoder();

/** Every household key this phone holds, by generation (what decodeBatch needs): the newest MAX_KEY_GENS at most. Load once per receive. */
export async function loadKeys(db: Db): Promise<Map<number, Uint8Array>> {
  const h = await getHousehold(db);
  const out = new Map<number, Uint8Array>();
  for (let g = h?.keyGen ?? 0; g >= 1 && g > (h?.keyGen ?? 0) - MAX_KEY_GENS; g--) {
    const s = await secretStore().get(keyName(g));
    if (s) out.set(g, unb64(s));
  }
  return out;
}
async function myPrivate(): Promise<Uint8Array> {
  const s = await secretStore().get(PRIVATE);
  if (!s) throw new Error('share: no member key on this phone');
  return unb64(s);
}
const activeMembers = (db: Db) => db.select().from(shareMembers).where(isNull(shareMembers.removedAt));

export async function createHousehold(db: Db, name: string, myName: string, now: Date): Promise<{ householdId: string }> {
  if (await getHousehold(db)) throw new Error('share: already in a household');
  const kp = newMemberKeyPair();
  const memberId = randomHex(16);
  await secretStore().set(PRIVATE, b64(kp.privateKey));
  await secretStore().set(keyName(1), b64(newHouseholdKey()));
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
  await secretStore().set(PRIVATE, b64(kp.privateKey));
  await setSetting(db, PENDING, { householdId: q.householdId, inviterPublicKey: q.inviterPublicKey, memberId, ownPublicKey: b64(kp.publicKey), nonce: q.nonce });
  await carrier.put(`pair-join-${q.householdId}-${memberId}`, pairMsg({ type: 'join', householdId: q.householdId, memberId, name, publicKey: b64(kp.publicKey), mac: joinMac(unb64(q.nonce), q.householdId, memberId, b64(kp.publicKey)) })); // the nonce itself never travels
  return { code: confirmationCode(unb64(q.inviterPublicKey), kp.publicKey, unb64(q.nonce)) };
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
    if (!m || m.type !== 'join' || m.householdId !== h.id || !MEMBER_ID.test(m.memberId) || typeof m.mac !== 'string' || typeof m.publicKey !== 'string') continue;
    if (!macEqual(m.mac, joinMac(unb64(invite.nonce), h.id, m.memberId, m.publicKey))) continue; // only a holder of the invite's nonce can make this
    if ((await db.select({ id: shareMembers.id }).from(shareMembers).where(eq(shareMembers.id, m.memberId)).limit(1))[0]) continue; // never an existing member's identity
    let theirPublic: Uint8Array;
    try { theirPublic = unb64(m.publicKey); } catch { continue; }
    if (theirPublic.length !== 32) continue;
    if ((await activeMembers(db)).length >= config.limits.maxMembers) throw new HouseholdFull();
    const name = cleanName(m.name);
    await setSetting(db, PENDING_JOIN, { memberId: m.memberId, name, publicKey: m.publicKey, file: f.name } satisfies PendingJoin);
    return { code: confirmationCode(unb64(me.publicKey), theirPublic, unb64(invite.nonce)), pendingId: m.memberId, name };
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
  const roster = [...members, joiner].map(({ id, name, color, publicKey, joinedAt }) => ({ id, name, color, publicKey, joinedAt }));
  await addMember(db, joiner);
  await announceMember(db, joiner, now);
  await carrier.put(`pair-key-${h.id}-${joiner.id}-${h.keyGen}`, pairMsg({
    type: 'key', householdId: h.id, to: joiner.id, gen: h.keyGen, from: me.publicKey,
    sealed: b64(sealKey(key, theirPublic, priv, sealContext(h.keyGen, h.id, joiner.id))),
    meta: b64(sealKey(enc.encode(JSON.stringify({ name: h.name, roster })), theirPublic, priv, sealContext(h.keyGen, h.id, joiner.id, 'meta'))), // names travel sealed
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

type PendingPairing = { householdId: string; inviterPublicKey: string; memberId: string; ownPublicKey: string; nonce: string; answered?: boolean };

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
  return confirmPairing(db, confirmationCode(unb64(p.inviterPublicKey), unb64(p.ownPublicKey), unb64(p.nonce)), carrier, now);
}

/** Joiner side: the owner saw different digits. Forgets the pairing; a welcome that arrives later joins nothing. */
export async function cancelJoin(db: Db, carrier: Carrier, now: Date): Promise<boolean> {
  return confirmPairing(db, '', carrier, now);
}

/** Joiner side: `code` is what the owner read off the inviter's screen. A wrong code forgets everything. */
export const confirmPairing = (db: Db, code: string, carrier: Carrier, now: Date): Promise<boolean> => {
  // One at a time: the wait screen's poll and a welcome file opened at the same moment both finish the same join (the second would insert the household again).
  const run = pairingQueue.then(() => confirmPairingNow(db, code, carrier, now));
  pairingQueue = run.then(() => undefined, () => undefined);
  return run;
};
let pairingQueue: Promise<void> = Promise.resolve();

async function confirmPairingNow(db: Db, code: string, carrier: Carrier, now: Date): Promise<boolean> {
  const p = await getSetting<PendingPairing | null>(db, PENDING);
  if (!p) return false;
  const inviter = unb64(p.inviterPublicKey);
  if (code !== confirmationCode(inviter, unb64(p.ownPublicKey), unb64(p.nonce))) {
    await setSetting(db, PENDING, null);
    await secretStore().delete(PRIVATE);
    return false;
  }
  const priv = await myPrivate();
  for (const f of await carrier.list(`pair-key-${p.householdId}-${p.memberId}-`)) {
    const m = await readMsg(carrier, f.name);
    if (!m || m.type !== 'key' || m.to !== p.memberId || m.householdId !== p.householdId || m.from !== p.inviterPublicKey || !Number.isInteger(m.gen) || m.gen < 1) continue;
    try {
      const key = openKey(unb64(m.sealed), inviter, priv, sealContext(m.gen, p.householdId, p.memberId));
      const meta = JSON.parse(dec.decode(openKey(unb64(m.meta), inviter, priv, sealContext(m.gen, p.householdId, p.memberId, 'meta')))) as { name: string; roster: { id: string; name: string; color: string; publicKey: string; joinedAt?: string }[] };
      if (key.length !== 32) continue;
      await secretStore().set(keyName(m.gen), b64(key));
      await createHouseholdRow(db, { id: p.householdId, name: cleanName(meta.name), myMemberId: p.memberId, now, keyGen: m.gen });
      for (const r of meta.roster.slice(0, config.limits.maxMembers)) {
        if (MEMBER_ID.test(r.id) && validKey(r.publicKey)) await addMember(db, { id: r.id, name: cleanName(r.name), color: validColor(r.color) ? r.color : COLORS[1], publicKey: r.publicKey, joinedAt: validJoinedAt(r.joinedAt, now) });
      }
      await setSetting(db, PENDING, null);
      await carrier.remove?.(f.name);
      return true;
    } catch (e) { log.warn('share: pairing message refused', safeErr(e)); }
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
  await secretStore().set(keyName(gen), b64(key));
  await db.update(shareHousehold).set({ keyGen: gen }).where(eq(shareHousehold.id, h.id));
  await announceRemoved(db, memberId, now); // recorded under the new key generation: the removed phone cannot read it
  for (const m of members) {
    if (m.id === h.myMemberId) continue;
    await carrier.put(`pair-key-${h.id}-${m.id}-${gen}`, pairMsg({ type: 'key', householdId: h.id, to: m.id, gen, from: me.publicKey, sealed: b64(sealKey(key, unb64(m.publicKey), priv, sealContext(gen, h.id, m.id))) }));
  }
  if (!carrier.manual) await writeSnapshotNow(db, carrier, now); // a rotation's snapshot goes up under the new key now (the file carrier's export carries one)
}

/**
 * Members pick up keys sealed to them (after a rotation). Only a known, active member's key may seal one, the generation, household
 * and recipient are bound into the seal (a relabelled or redirected message does not open), and generations are taken strictly in
 * order (+1 each; a member who missed two takes them one after the other). Returns the new generation, if any.
 */
export async function collectKeys(db: Db, carrier: Carrier): Promise<number | null> {
  const h = await getHousehold(db);
  if (!h) return null;
  const members = await activeMembers(db);
  const priv = await myPrivate();
  const found: { gen: number; sealed: string; from: string }[] = [];
  for (const f of await carrier.list(`pair-key-${h.id}-${h.myMemberId}-`)) {
    const m = await readMsg(carrier, f.name);
    if (!m || m.type !== 'key' || m.to !== h.myMemberId || m.householdId !== h.id || !Number.isInteger(m.gen) || m.gen <= h.keyGen || typeof m.sealed !== 'string' || typeof m.from !== 'string') continue;
    found.push({ gen: m.gen, sealed: m.sealed, from: m.from });
  }
  let best = h.keyGen;
  for (const m of found.sort((x, y) => x.gen - y.gen)) {
    const from = members.find((x) => x.publicKey === m.from);
    if (!from || m.gen !== best + 1) continue;
    try {
      const key = openKey(unb64(m.sealed), unb64(from.publicKey), priv, sealContext(m.gen, h.id, h.myMemberId));
      if (key.length !== 32) continue;
      await secretStore().set(keyName(m.gen), b64(key));
      best = m.gen;
    } catch (e) { log.warn('share: key message refused', safeErr(e)); }
  }
  if (best === h.keyGen) return null;
  await db.update(shareHousehold).set({ keyGen: best }).where(eq(shareHousehold.id, h.id));
  return best;
}

/**
 * Leaving a household that has other members: the same rotation as a removal, for myself. A new key is sealed to each remaining
 * member (queued on the carrier; with the file carrier the caller exports the file before wiping), my own removal is announced under
 * the new generation and, on a carrier that syncs by itself, uploaded now (the outbox is wiped with the household). The new key
 * is wiped with everything else, so the leaver holds none. False when nobody else is in the household (nothing to rotate).
 */
export async function leaveRotation(db: Db, carrier: Carrier, now: Date): Promise<boolean> {
  const h = await getHousehold(db);
  if (!h) return false;
  const others = (await activeMembers(db)).filter((m) => m.id !== h.myMemberId);
  if (!others.length) return false;
  const gen = h.keyGen + 1;
  const key = newHouseholdKey();
  const priv = await myPrivate();
  const me = (await db.select().from(shareMembers).where(eq(shareMembers.id, h.myMemberId)))[0];
  await secretStore().set(keyName(gen), b64(key));
  await db.update(shareHousehold).set({ keyGen: gen }).where(eq(shareHousehold.id, h.id));
  await announceRemoved(db, h.myMemberId, now);
  for (const m of others) {
    await carrier.put(`pair-key-${h.id}-${m.id}-${gen}`, pairMsg({ type: 'key', householdId: h.id, to: m.id, gen, from: me.publicKey, sealed: b64(sealKey(key, unb64(m.publicKey), priv, sealContext(gen, h.id, m.id))) }));
  }
  if (!carrier.manual) {
    const row = (await db.select().from(shareOutbox).where(sql`json_extract(${shareOutbox.record}, '$.entity.type') = 'member' and json_extract(${shareOutbox.record}, '$.field') = '_deleted'`).limit(1))[0];
    if (row) {
      const name = `members/${h.myMemberId}/${clockName({ wall: now.getTime(), counter: Math.floor(Math.random() * 100000), member: h.myMemberId })}`;
      await carrier.put(name, encodeBatch([JSON.parse(row.record)], key, { householdId: h.id, keyGen: gen, batchId: randomHex(16) }));
    }
    await writeSnapshotNow(db, carrier, now);
  }
  return true;
}

/** Leaves: every share table, setting and key goes; the rows stay but lose their share ids (a later re-join starts clean). */
export async function leaveHousehold(db: Db, now: Date, carrier?: Carrier): Promise<void> {
  if (carrier && !carrier.manual) await leaveRotation(db, carrier, now); // a file carrier: the caller runs leaveRotation, exports, then leaves
  await clearHousehold(db);
  for (const t of [wishlist, shoppingLists, shoppingItems, goals, purchases, tasks]) await db.update(t).set({ shareId: null });
}
