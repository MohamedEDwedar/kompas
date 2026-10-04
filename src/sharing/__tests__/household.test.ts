import { makeTestDb } from '@/data/__tests__/testDb';
import { shareMembers, shareOutbox, wishlist } from '@/data/schema';
import { memoryCarrier } from '../carriers/memory';
import { decodeBatch, encodeBatch } from '../batch';
import { applyBatch } from '../incoming';
import { renameMe } from '../members';
import type { ChangeRecord } from '../records';
import { collectKeys, confirmJoin, confirmPairing, createHousehold, HouseholdFull, inviteCode, joinFromQr, leaveHousehold, loadKeys, pendingJoin, QrExpired, rejectJoin, removeMember } from '../household';
import { getHousehold, setSharedType } from '../repo';
import { NOW } from '../testHelpers';

// One process, one keystore mock: each "phone" owns a store and `on` switches to it before a call.
let mockStore = new Map<string, string>();
jest.mock('@/integrations/secrets/secureStore', () => ({
  getSecret: async (k: string) => mockStore.get(k) ?? null,
  setSecret: async (k: string, v: string) => { mockStore.set(k, v); },
  deleteSecret: async (k: string) => { mockStore.delete(k); },
}));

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

test('no key is posted before confirmJoin; a substituted public key gives different codes and rejecting it posts nothing', async () => {
  const a = phone(), b = phone(), mitm = phone(), carrier = memoryCarrier();
  await on(a, () => createHousehold(a.db, 'Home', 'Sam', NOW));
  const inv = await on(a, () => inviteCode(a.db, NOW));
  const joined = await on(b, () => joinFromQr(b.db, inv.qrPayload, 'Sara', carrier, NOW));
  const mitmPublic = await on(mitm, async () => { await createHousehold(mitm.db, 'x', 'Eve', NOW); return (await mitm.db.select().from(shareMembers))[0].publicKey; });
  const [file] = [...carrier.files.keys()];
  const msg = JSON.parse(new TextDecoder().decode(carrier.files.get(file)!.bytes));
  await carrier.put(file, new TextEncoder().encode(JSON.stringify({ ...msg, publicKey: mitmPublic })));
  const pend = await on(a, () => pendingJoin(a.db, carrier, NOW));
  expect(pend!.code).not.toBe(joined.code);
  expect([...carrier.files.keys()].filter((k) => k.startsWith('pair-key-'))).toEqual([]);
  await on(a, () => rejectJoin(a.db, pend!.pendingId, carrier));
  expect([...carrier.files.keys()]).toEqual([]);
  expect(await members(a)).toHaveLength(1);
  await expect(on(a, () => confirmJoin(a.db, pend!.pendingId, carrier, NOW))).rejects.toThrow();
  expect(await on(a, () => pendingJoin(a.db, carrier, NOW))).toBeNull(); // the invite is spent
  expect(await on(b, () => confirmPairing(b.db, joined.code, carrier, NOW))).toBe(false); // no key arrived
  expect(await on(b, () => getHousehold(b.db))).toBeNull();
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
