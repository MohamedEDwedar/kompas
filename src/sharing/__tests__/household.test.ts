import { makeTestDb } from '@/data/__tests__/testDb';
import { shareHousehold, shareMembers, shareOutbox, wishlist } from '@/data/schema';
import { memoryCarrier } from '../carriers/memory';
import { decodeBatch, encodeBatch } from '../batch';
import { applyBatch } from '../incoming';
import { applyMemberFields, recolorMe, renameMe, vetMemberRecords } from '../members';
import { log } from '@/lib/log';
import { joinMac } from '../crypto';
import type { ChangeRecord } from '../records';
import { collectKeys, confirmJoin, confirmPairing, createHousehold, HouseholdFull, inviteCode, joinFromQr, leaveHousehold, leaveRotation, loadKeys, pendingJoin, QrExpired, rejectJoin, removeMember } from '../household';
import { getHousehold, setSharedType } from '../repo';
import { NOW } from '../testHelpers';

// One process, one keystore mock: each "phone" owns a store and `on` switches to it before a call.
let mockStore = new Map<string, string>();
let mockReads = 0;
jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({
  get: async (k: string) => { mockReads++; return mockStore.get(k) ?? null; },
  set: async (k: string, v: string) => { mockStore.set(k, v); },
  delete: async (k: string) => { mockStore.delete(k); },
}) }));

type Phone = ReturnType<typeof makeTestDb> & { store: Map<string, string>; memberId?: string };
const phone = (): Phone => ({ ...makeTestDb(), store: new Map() });
function on<T>(p: Phone, fn: () => Promise<T>): Promise<T> { mockStore = p.store; return fn(); }
const members = (p: Phone) => on(p, () => p.db.select().from(shareMembers));
const keys = (p: Phone) => on(p, () => loadKeys(p.db));

async function pair(creator: Phone, joiner: Phone, name: string, carrier = memoryCarrier()) {
  const inv = await on(creator, () => inviteCode(creator.db, NOW));
  const joined = await on(joiner, () => joinFromQr(joiner.db, inv.qrPayload, name, carrier, NOW));
  const pend = await on(creator, () => pendingJoin(creator.db, carrier, NOW));
  expect(pend!.code).toBe(joined.code);
  expect([...carrier.files.keys()].filter((k) => k.startsWith('pair-key-'))).toEqual([]); // nothing secret before the owner confirms
  const acc = await on(creator, () => confirmJoin(creator.db, pend!.pendingId, carrier, NOW));
  expect(await on(joiner, () => confirmPairing(joiner.db, joined.code, carrier, NOW))).toBe(true);
  joiner.memberId = acc.memberId;
  return acc;
}

test('a full invite, join and confirm gives both phones the same household key and the same code', async () => {
  const a = phone(), b = phone(), carrier = memoryCarrier();
  await on(a, () => createHousehold(a.db, 'Home', 'Sam', NOW));
  await pair(a, b, 'Sara', carrier);
  expect((await keys(b)).get(1)).toEqual((await keys(a)).get(1));
  expect((await members(a)).map((m) => m.name).sort()).toEqual(['Sam', 'Sara']);
  expect((await members(b)).map((m) => m.name).sort()).toEqual(['Sam', 'Sara']);
  expect((await on(b, () => getHousehold(b.db)))!.name).toBe('Home');
  expect([...carrier.files.keys()]).toEqual([]); // both pairing messages were removed
});

test('pairing messages carry public keys and sealed keys only', async () => {
  const a = phone(), b = phone(), carrier = memoryCarrier();
  await on(a, () => createHousehold(a.db, 'Secret Home', 'Sam', NOW));
  const inv = await on(a, () => inviteCode(a.db, NOW));
  await on(b, () => joinFromQr(b.db, inv.qrPayload, 'Sara', carrier, NOW));
  const pend = await on(a, () => pendingJoin(a.db, carrier, NOW));
  await on(a, () => confirmJoin(a.db, pend!.pendingId, carrier, NOW));
  const wire = [...carrier.files.values()].map((f) => new TextDecoder().decode(f.bytes)).join('');
  expect(wire).toContain('"kind":"pair"');
  expect(wire).not.toContain('Secret Home');
  expect(wire).not.toContain('Sam');
});

test('a wrong code cancels, an expired QR is refused, a seventh member is refused', async () => {
  const a = phone(), b = phone(), carrier = memoryCarrier();
  await on(a, () => createHousehold(a.db, 'Home', 'Sam', NOW));
  const inv = await on(a, () => inviteCode(a.db, NOW));
  const joined = await on(b, () => joinFromQr(b.db, inv.qrPayload, 'Sara', carrier, NOW));
  await on(a, () => pendingJoin(a.db, carrier, NOW));
  const wrong = joined.code === '000000' ? '000001' : '000000';
  expect(await on(b, () => confirmPairing(b.db, wrong, carrier, NOW))).toBe(false);
  expect(await on(b, () => getHousehold(b.db))).toBeNull();
  expect(b.store.size).toBe(0); // the private key is gone too
  const late = new Date(NOW.getTime() + 11 * 60_000);
  const inv2 = await on(a, () => inviteCode(a.db, NOW));
  await expect(on(b, () => joinFromQr(b.db, inv2.qrPayload, 'Sara', carrier, late))).rejects.toBeInstanceOf(QrExpired);

  const full = phone();
  await on(full, () => createHousehold(full.db, 'Big', 'Owner', NOW));
  for (let i = 0; i < 5; i++) await pair(full, phone(), `M${i}`);
  expect(await members(full)).toHaveLength(6);
  const seventh = phone(), c2 = memoryCarrier();
  const inv3 = await on(full, () => inviteCode(full.db, NOW));
  await on(seventh, () => joinFromQr(seventh.db, inv3.qrPayload, 'Late', c2, NOW));
  await expect(on(full, () => pendingJoin(full.db, c2, NOW))).rejects.toBeInstanceOf(HouseholdFull);
  expect(await members(full)).toHaveLength(6);
});

test('an invite works once; a replaced invite no longer matches', async () => {
  const a = phone(), b = phone(), c = phone(), carrier = memoryCarrier();
  await on(a, () => createHousehold(a.db, 'Home', 'Sam', NOW));
  const old = await on(a, () => inviteCode(a.db, NOW));
  await on(a, () => inviteCode(a.db, NOW)); // replaces the first
  await on(b, () => joinFromQr(b.db, old.qrPayload, 'Old', carrier, NOW));
  expect(await on(a, () => pendingJoin(a.db, carrier, NOW))).toBeNull(); // wrong nonce
  await pair(a, c, 'Cee', memoryCarrier());
  expect(await on(a, () => pendingJoin(a.db, carrier, NOW))).toBeNull(); // used up
});

test('Review Focus 2 (rotation part): after removeMember the removed phone cannot read batches of the new generation', async () => {
  const a = phone(), b = phone(), c = phone(), carrier = memoryCarrier();
  const { householdId } = await on(a, () => createHousehold(a.db, 'Home', 'Sam', NOW));
  await pair(a, b, 'Sara', carrier);
  await pair(a, c, 'Cee', carrier);
  await on(a, () => removeMember(a.db, c.memberId!, carrier, NOW));
  expect((await on(a, () => getHousehold(a.db)))!.keyGen).toBe(2);
  expect(await on(b, () => collectKeys(b.db, carrier))).toBe(2);
  expect(await on(c, () => collectKeys(c.db, carrier))).toBeNull(); // nothing was sealed to c
  const records = [{ id: 'r', entity: { type: 'wish' as const, shareId: 'a'.repeat(32) }, field: 'label', value: 'Bike', hlc: { wall: 1, counter: 0, member: 'x' }, author: 'x', keyGen: 2 }];
  const batch = encodeBatch(records, (await keys(a)).get(2)!, { householdId, keyGen: 2, batchId: '11111111-1111-1111-1111-111111111111' });
  expect(decodeBatch(batch, await keys(c), householdId)).toEqual({ error: 'unknown-key' });
  expect(decodeBatch(batch, await keys(b), householdId)).toMatchObject({ records });
  expect((await members(a)).find((m) => m.id === c.memberId)!.removedAt).not.toBeNull();
});

test('a key message whose sender is not in the roster is ignored', async () => {
  const a = phone(), b = phone(), carrier = memoryCarrier();
  await on(a, () => createHousehold(a.db, 'Home', 'Sam', NOW));
  await pair(a, b, 'Sara', carrier);
  const h = (await on(a, () => getHousehold(a.db)))!;
  const fake = new TextEncoder().encode(JSON.stringify({ kind: 'pair', type: 'key', householdId: h.id, to: b.memberId, gen: 2, from: 'AAAA', sealed: 'AAAA' }));
  await carrier.put(`pair-key-${h.id}-${b.memberId}-2`, fake);
  expect(await on(b, () => collectKeys(b.db, carrier))).toBeNull();
});

test('leaveHousehold clears share data and keys but keeps the shared wishes', async () => {
  const a = phone(), b = phone(), carrier = memoryCarrier();
  await on(a, () => createHousehold(a.db, 'Home', 'Sam', NOW));
  await pair(a, b, 'Sara', carrier);
  await on(b, async () => {
    await setSharedType(b.db, 'wish', true);
    await b.db.insert(wishlist).values({ label: 'Bike', amountCents: 1, createdAt: 'x', decideAfter: 'x', status: 'parked', shareId: 'abc' });
    await leaveHousehold(b.db, NOW);
  });
  expect(await on(b, () => getHousehold(b.db))).toBeNull();
  expect(b.store.size).toBe(0);
  const rows = await b.db.select().from(wishlist);
  expect(rows.map((r) => [r.label, r.shareId])).toEqual([['Bike', null]]);
});

test('S3: a join file with a substituted public key, without the QR nonce, or with a mac from another nonce is refused and nothing is posted', async () => {
  const a = phone(), b = phone(), mitm = phone(), carrier = memoryCarrier();
  await on(a, () => createHousehold(a.db, 'Home', 'Sam', NOW));
  const inv = await on(a, () => inviteCode(a.db, NOW));
  await on(b, () => joinFromQr(b.db, inv.qrPayload, 'Sara', carrier, NOW));
  const mitmPublic = await on(mitm, async () => { await createHousehold(mitm.db, 'x', 'Eve', NOW); return (await mitm.db.select().from(shareMembers))[0].publicKey; });
  const [file] = [...carrier.files.keys()];
  const msg = JSON.parse(new TextDecoder().decode(carrier.files.get(file)!.bytes));
  expect(msg.nonce).toBeUndefined(); // the nonce never travels in clear
  const put = (m: object) => carrier.put(file, new TextEncoder().encode(JSON.stringify(m)));
  await put({ ...msg, publicKey: mitmPublic }); // key substituted, mac kept
  expect(await on(a, () => pendingJoin(a.db, carrier, NOW))).toBeNull();
  const { mac: _mac, ...noMac } = msg;
  await put(noMac); // an attacker without the nonce has no mac
  expect(await on(a, () => pendingJoin(a.db, carrier, NOW))).toBeNull();
  await put({ ...msg, mac: msg.mac.replace(/^./, msg.mac[0] === 'A' ? 'B' : 'A') });
  expect(await on(a, () => pendingJoin(a.db, carrier, NOW))).toBeNull();
  await put({ ...noMac, nonce: JSON.parse(inv.qrPayload).nonce }); // the nonce in clear instead of a mac is not accepted either
  expect(await on(a, () => pendingJoin(a.db, carrier, NOW))).toBeNull();
  expect([...carrier.files.keys()].filter((k) => k.startsWith('pair-key-'))).toEqual([]);
  expect(await members(a)).toHaveLength(1);
  await put(msg); // the genuine message still works
  expect(await on(a, () => pendingJoin(a.db, carrier, NOW))).not.toBeNull();
});

test('confirmJoin after the invite window fails and posts nothing', async () => {
  const a = phone(), b = phone(), carrier = memoryCarrier();
  await on(a, () => createHousehold(a.db, 'Home', 'Sam', NOW));
  const inv = await on(a, () => inviteCode(a.db, NOW));
  await on(b, () => joinFromQr(b.db, inv.qrPayload, 'Sara', carrier, NOW));
  const pend = await on(a, () => pendingJoin(a.db, carrier, NOW));
  const late = new Date(NOW.getTime() + 11 * 60_000);
  await expect(on(a, () => confirmJoin(a.db, pend!.pendingId, carrier, late))).rejects.toBeInstanceOf(QrExpired);
  expect([...carrier.files.keys()].filter((k) => k.startsWith('pair-key-'))).toEqual([]);
  expect(await members(a)).toHaveLength(1);
});

const outboxOf = async (p: Phone) => (await on(p, () => p.db.select().from(shareOutbox))).map((r) => JSON.parse(r.record) as ChangeRecord);
async function deliver(from: Phone, to: Phone, householdId: string, gen: number, id: string) {
  const k = (await keys(from)).get(gen)!;
  const records = (await outboxOf(from)).filter((r) => r.keyGen === gen);
  return on(to, () => applyBatch(to.db, encodeBatch(records, k, { householdId, keyGen: gen, batchId: id }), NOW));
}

test("three phones: B learns C (name, color, key) from the next batch, then the rename, then the removal", async () => {
  const a = phone(), b = phone(), c = phone(), carrier = memoryCarrier();
  const { householdId } = await on(a, () => createHousehold(a.db, 'Home', 'Sam', NOW));
  await pair(a, b, 'Sara', carrier);
  await pair(a, c, 'Cee', carrier);
  expect((await members(b)).map((m) => m.name).sort()).toEqual(['Sam', 'Sara']);
  await deliver(a, b, householdId, 1, '11111111-1111-1111-1111-111111111111');
  const bSees = await members(b);
  expect(bSees.map((m) => m.name).sort()).toEqual(['Cee', 'Sam', 'Sara']);
  expect(bSees.find((m) => m.id === c.memberId)!.publicKey).toBe((await members(c)).find((m) => m.id === c.memberId)!.publicKey);
  // C renames themself; B learns it
  await on(c, () => renameMe(c.db, 'Cecilia', new Date(NOW.getTime() + 500)));
  const k1 = (await keys(c)).get(1)!;
  const recs = (await outboxOf(c)).filter((r) => r.entity.type === 'member');
  await on(b, () => applyBatch(b.db, encodeBatch(recs, k1, { householdId, keyGen: 1, batchId: '22222222-2222-2222-2222-222222222222' }), new Date(NOW.getTime() + 1000)));
  expect((await members(b)).find((m) => m.id === c.memberId)!.name).toBe('Cecilia');
  // A removes C; B learns it from the batch of the new generation
  await on(a, () => removeMember(a.db, c.memberId!, carrier, new Date(NOW.getTime() + 2000)));
  await on(b, () => collectKeys(b.db, carrier));
  await deliver(a, b, householdId, 2, '33333333-3333-3333-3333-333333333333');
  expect((await members(b)).find((m) => m.id === c.memberId)!.removedAt).not.toBeNull();
});

const readKeyMsg = (carrier: ReturnType<typeof memoryCarrier>, name: string) => JSON.parse(new TextDecoder().decode(carrier.files.get(name)!.bytes));
const keyFile = (carrier: ReturnType<typeof memoryCarrier>, to: string, gen: number) => [...carrier.files.keys()].find((k) => k.startsWith('pair-key-') && k.includes(to) && k.endsWith(`-${gen}`))!;

test('S2: a relabelled key generation is refused (gen is sealed), keyGen stays, and the real rotation still lands', async () => {
  const a = phone(), b = phone(), c = phone(), carrier = memoryCarrier();
  await on(a, () => createHousehold(a.db, 'Home', 'Sam', NOW));
  await pair(a, b, 'Sara', carrier);
  await pair(a, c, 'Cee', carrier);
  const h = (await on(a, () => getHousehold(a.db)))!;
  await on(a, () => removeMember(a.db, c.memberId!, carrier, NOW));
  const real = readKeyMsg(carrier, keyFile(carrier, b.memberId!, 2));
  await carrier.remove!(keyFile(carrier, b.memberId!, 2));
  for (const gen of [1_000_000_000, 3, 5]) {
    await carrier.put(`pair-key-${h.id}-${b.memberId}-${gen}`, new TextEncoder().encode(JSON.stringify({ ...real, gen })));
    expect(await on(b, () => collectKeys(b.db, carrier))).toBeNull();
    await carrier.remove!(`pair-key-${h.id}-${b.memberId}-${gen}`);
  }
  expect((await on(b, () => getHousehold(b.db)))!.keyGen).toBe(1);
  expect([...(await keys(b)).keys()]).toEqual([1]);
  await carrier.put(`pair-key-${h.id}-${b.memberId}-2`, new TextEncoder().encode(JSON.stringify(real)));
  expect(await on(b, () => collectKeys(b.db, carrier))).toBe(2);
});

test('S2: a member who missed two rotations takes them in order', async () => {
  const a = phone(), b = phone(), c = phone(), d = phone(), carrier = memoryCarrier();
  await on(a, () => createHousehold(a.db, 'Home', 'Sam', NOW));
  await pair(a, b, 'Sara', carrier); await pair(a, c, 'Cee', carrier); await pair(a, d, 'Dee', carrier);
  await on(a, () => removeMember(a.db, c.memberId!, carrier, NOW));
  await on(a, () => removeMember(a.db, d.memberId!, carrier, NOW));
  expect((await on(a, () => getHousehold(a.db)))!.keyGen).toBe(3);
  expect(await on(b, () => collectKeys(b.db, carrier))).toBe(3);
  expect((await keys(b)).get(3)).toEqual((await keys(a)).get(3));
  expect((await keys(b)).get(2)).toEqual((await keys(a)).get(2));
});

test('S2: a gap is not skipped (generation 3 alone does not move a phone on generation 1)', async () => {
  const a = phone(), b = phone(), c = phone(), d = phone(), carrier = memoryCarrier();
  await on(a, () => createHousehold(a.db, 'Home', 'Sam', NOW));
  await pair(a, b, 'Sara', carrier); await pair(a, c, 'Cee', carrier); await pair(a, d, 'Dee', carrier);
  await on(a, () => removeMember(a.db, c.memberId!, carrier, NOW));
  await on(a, () => removeMember(a.db, d.memberId!, carrier, NOW));
  await carrier.remove!(keyFile(carrier, b.memberId!, 2));
  expect(await on(b, () => collectKeys(b.db, carrier))).toBeNull();
  expect((await on(b, () => getHousehold(b.db)))!.keyGen).toBe(1);
});

test('S2: loadKeys reads at most 64 stored generations, however large keyGen is', async () => {
  const a = phone(); await on(a, () => createHousehold(a.db, 'Home', 'Sam', NOW));
  await a.db.update(shareHousehold).set({ keyGen: 1_000_000_000 });
  mockReads = 0;
  await on(a, () => loadKeys(a.db));
  expect(mockReads).toBeLessThanOrEqual(64);
});

test('S17: a join whose member id already exists is skipped; S6: member records are vetted by author', async () => {
  const a = phone(), b = phone(), carrier = memoryCarrier();
  await on(a, () => createHousehold(a.db, 'Home', 'Sam', NOW));
  await pair(a, b, 'Sara', carrier);
  const me = (await members(a)).find((m) => m.name === 'Sam')!;
  const saraId = b.memberId!;

  const rec = (field: string, value: unknown, author: string, shareId: string, keyGen = 2) => ({ id: field + author, entity: { type: 'member' as const, shareId }, field, value, hlc: { wall: 1, counter: 0, member: author }, author, keyGen });
  const kept = await on(a, () => vetMemberRecords(a.db, me.id, [
    rec('name', 'Hijack', me.id, saraId),            // someone else renames Sara: dropped
    rec('name', 'Sara II', saraId, saraId),          // Sara renames herself: kept
    rec('color', 'koffie', me.id, saraId),           // dropped
    rec('_deleted', true, me.id, me.id),             // a delete of my own id: dropped
    rec('_deleted', true, saraId, me.id),            // dropped as well (target is me)
    rec('_deleted', true, saraId, saraId, 1),        // Sara leaves herself: kept
    rec('_deleted', true, me.id, saraId, 1),         // a removal with no rotation (gen 1): dropped
    rec('_deleted', true, me.id, saraId, 2),         // a removal after a rotation, by an active member: kept
  ]));
  expect(kept.map((r) => `${r.field}:${r.author === saraId ? 'sara' : 'me'}:${r.entity.shareId === saraId ? 'sara' : 'me'}:${r.keyGen}`)).toEqual(['name:sara:sara:2', '_deleted:sara:sara:1', '_deleted:me:sara:2']);
});

test('S17: pendingJoin skips a join message that reuses an existing member id', async () => {
  const a = phone(), b = phone(), evil = phone(), carrier = memoryCarrier();
  await on(a, () => createHousehold(a.db, 'Home', 'Sam', NOW));
  await pair(a, b, 'Sara', carrier);
  const inv = await on(a, () => inviteCode(a.db, NOW));
  const c2 = memoryCarrier();
  await on(evil, () => joinFromQr(evil.db, inv.qrPayload, 'Evil', c2, NOW));
  const [f] = [...c2.files.keys()];
  const m = readKeyMsg(c2, f);
  // the attacker genuinely holds the nonce (it is in the invite) and signs a join under Sara's id
  const nonce = Uint8Array.from(atob(JSON.parse(inv.qrPayload).nonce), (ch) => ch.charCodeAt(0));
  const mac = joinMac(nonce, m.householdId, b.memberId!, m.publicKey);
  await c2.remove!(f);
  await c2.put(`pair-join-${m.householdId}-${b.memberId}`, new TextEncoder().encode(JSON.stringify({ ...m, memberId: b.memberId, mac })));
  expect(await on(a, () => pendingJoin(a.db, c2, NOW))).toBeNull();
});

test('S12: a member colour outside the palette is not stored (existing member, new member)', async () => {
  const a = phone(), b = phone(), carrier = memoryCarrier();
  await on(a, () => createHousehold(a.db, 'Home', 'Sam', NOW));
  await pair(a, b, 'Sara', carrier);
  const sara = b.memberId!;
  const before = (await members(a)).find((m) => m.id === sara)!.color;
  await on(a, () => applyMemberFields(a.db, sara, { color: 'constructor' }, NOW));
  expect((await members(a)).find((m) => m.id === sara)!.color).toBe(before);
  await on(a, () => applyMemberFields(a.db, sara, { color: 'koffie' }, NOW));
  expect((await members(a)).find((m) => m.id === sara)!.color).toBe('koffie');
  const pk = (await members(a))[0].publicKey;
  await on(a, () => applyMemberFields(a.db, 'f'.repeat(32), { publicKey: pk, name: 'New', color: '__proto__' }, NOW));
  expect((await members(a)).find((m) => m.id === 'f'.repeat(32))!.color).toBe('vers');
});

test('U7: recolorMe changes my colour locally and sends a colour record; an unknown colour is refused', async () => {
  const a = phone(); await on(a, () => createHousehold(a.db, 'Home', 'Sam', NOW));
  await on(a, () => recolorMe(a.db, 'koffie', NOW));
  expect((await members(a))[0].color).toBe('koffie');
  const out = (await a.db.select().from(shareOutbox)).map((r) => JSON.parse(r.record));
  expect(out.some((r) => r.entity.type === 'member' && r.field === 'color' && r.value === 'koffie')).toBe(true);
  await expect(on(a, () => recolorMe(a.db, 'constructor', NOW))).rejects.toThrow();
});

test('U3: leaving with members left rotates the key for them, announces the leaver, and the leaver keeps nothing', async () => {
  const a = phone(), b = phone(), c = phone(), carrier = memoryCarrier();
  const { householdId } = await on(a, () => createHousehold(a.db, 'Home', 'Sam', NOW));
  await pair(a, b, 'Sara', carrier);
  await pair(a, c, 'Cee', carrier);
  await deliver(a, b, householdId, 1, '66666666-6666-6666-6666-666666666666'); // B learns about C
  expect(await on(b, () => leaveRotation(b.db, carrier, NOW))).toBe(true);
  expect(await on(a, () => collectKeys(a.db, carrier))).toBe(2);
  expect(await on(c, () => collectKeys(c.db, carrier))).toBe(2);
  const names = [...carrier.files.keys()].filter((k) => k.startsWith(`members/${b.memberId}/`));
  expect(names).toHaveLength(1); // the announcement of my own removal, under the new key
  const r = await on(a, () => applyBatch(a.db, carrier.files.get(names[0])!.bytes, NOW));
  expect(r).not.toBeNull();
  expect((await members(a)).find((m) => m.id === b.memberId)!.removedAt).not.toBeNull();
  await on(b, () => leaveHousehold(b.db, NOW));
  expect(b.store.size).toBe(0);
});

test('U3: the last member leaving just wipes (nobody to rotate for)', async () => {
  const a = phone(), carrier = memoryCarrier();
  await on(a, () => createHousehold(a.db, 'Home', 'Sam', NOW));
  expect(await on(a, () => leaveRotation(a.db, carrier, NOW))).toBe(false);
  expect([...carrier.files.keys()]).toEqual([]);
});

test('S13: a refused key message logs no query parameters', async () => {
  const a = phone(), b = phone(), carrier = memoryCarrier();
  await on(a, () => createHousehold(a.db, 'Home', 'Sam', NOW));
  await pair(a, b, 'Sara', carrier);
  const warn = jest.spyOn(log, 'warn').mockImplementation(() => undefined);
  const h = (await on(a, () => getHousehold(a.db)))!;
  const from = (await members(a)).find((m) => m.name === 'Sam')!.publicKey;
  await carrier.put(`pair-key-${h.id}-${b.memberId}-2`, new TextEncoder().encode(JSON.stringify({ kind: 'pair', type: 'key', householdId: h.id, to: b.memberId, gen: 2, from, sealed: 'A'.repeat(88) })));
  await on(b, () => collectKeys(b.db, carrier));
  expect(warn).toHaveBeenCalled();
  for (const call of warn.mock.calls) expect(JSON.stringify(call)).not.toMatch(/params|Sara|Sam/);
  warn.mockRestore();
});
