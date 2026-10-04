import { eq, sql } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { shareFields, shareHousehold, shareLinks, shareMembers, shareOutbox, wishlist } from '@/data/schema';
import { log } from '@/lib/log';
import { decodeBatch, encodeBatch } from '../batch';
import { memoryCarrier } from '../carriers/memory';
import { CarrierAuthRequired, CarrierFolderGone, CarrierUnavailable, type Carrier } from '../carriers/types';
import { compactIfDue, writeSnapshotNow } from '../compact';
import { loadKeys, confirmJoin, confirmPairing, createHousehold, inviteCode, joinFromQr, pendingJoin, removeMember } from '../household';
import { emitRecords, recordLocalChange } from '../record';
import { getHousehold, linkFor, setSharedType } from '../repo';
import { runShareSync } from '../sync';
import { NOW } from '../testHelpers';
import config from '../../../config/sharing.json';

let mockStore = new Map<string, string>();
const mockReads: string[] = [];
jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({
  get: async (k: string) => { mockReads.push(k); return mockStore.get(k) ?? null; },
  set: async (k: string, v: string) => { mockStore.set(k, v); },
  delete: async (k: string) => { mockStore.delete(k); },
}) }));

type Phone = ReturnType<typeof makeTestDb> & { store: Map<string, string> };
const phone = (): Phone => ({ ...makeTestDb(), store: new Map() });
const on = <T,>(p: Phone, fn: () => Promise<T>): Promise<T> => { mockStore = p.store; return fn(); };
const sync = (p: Phone, c: Carrier | null, now = NOW) => on(p, () => runShareSync(p.db, c, now));
const wishes = (p: Phone) => p.db.select({ label: wishlist.label, amountCents: wishlist.amountCents, shareId: wishlist.shareId }).from(wishlist).orderBy(wishlist.label);
const addWish = async (p: Phone, label: string) => {
  const id = (await p.db.insert(wishlist).values({ label, amountCents: 100, createdAt: 'x', decideAfter: 'x', status: 'parked' }).returning({ id: wishlist.id }))[0].id;
  await on(p, () => recordLocalChange(p.db, 'wish', id, 'created', NOW));
  return id;
};

async function pairInto(creator: Phone, joiner: Phone, carrier: Carrier, now = NOW) {
  const inv = await on(creator, () => inviteCode(creator.db, now));
  const joined = await on(joiner, () => joinFromQr(joiner.db, inv.qrPayload, 'Sara', carrier, now));
  const pend = await on(creator, () => pendingJoin(creator.db, carrier, now));
  await on(creator, () => confirmJoin(creator.db, pend!.pendingId, carrier, now));
  await on(joiner, () => confirmPairing(joiner.db, joined.code, carrier, now));
  await on(joiner, () => setSharedType(joiner.db, 'wish', true));
}

/** Two phones in one household with the wish type on, over one carrier. */
async function pair2() {
  const a = phone(), b = phone(), carrier = memoryCarrier();
  await on(a, () => createHousehold(a.db, 'Home', 'Sam', NOW));
  await on(a, () => setSharedType(a.db, 'wish', true));
  await pairInto(a, b, carrier, new Date(NOW.getTime() + 60_000)); // later than the creator
  const idOf = async (p: Phone) => (await on(p, () => getHousehold(p.db)))!.myMemberId;
  const [lo, hi] = (await idOf(a)) < (await idOf(b)) ? [a, b] : [b, a]; // lo is the phone that compacts
  return { a, b, carrier, lo, hi };
}

afterEach(() => jest.restoreAllMocks());

test('no household or no carrier: zeros', async () => {
  expect(await sync(phone(), memoryCarrier())).toEqual({ sent: 0, received: 0, rejected: 0, areas: new Set() });
  const { a } = await pair2();
  expect(await sync(a, null)).toEqual({ sent: 0, received: 0, rejected: 0, areas: new Set() });
});

test('A edits a wish: B receives it once; the second run receives nothing; a batch listed again applies once', async () => {
  const { a, b, carrier } = await pair2();
  const id = await addWish(a, 'Bike');
  const first = await sync(a, carrier);
  expect(first.sent).toBeGreaterThan(1);
  expect((await sync(b, carrier)).received).toBeGreaterThan(0); // C12: counts applied changes, not the records sent
  expect(await wishes(b)).toEqual([{ label: 'Bike', amountCents: 100, shareId: expect.any(String) }]);

  await a.db.update(wishlist).set({ label: 'Bike 2' });
  await on(a, () => recordLocalChange(a.db, 'wish', id, { label: 'Bike 2' }, NOW));
  expect(await sync(a, carrier)).toMatchObject({ sent: 1, received: 0 });
  const r = await sync(b, carrier);
  expect(r).toMatchObject({ sent: 0, received: 1, rejected: 0 });
  expect([...r.areas]).toEqual(['plan']);
  expect((await wishes(b))[0].label).toBe('Bike 2');
  expect(await sync(b, carrier)).toMatchObject({ received: 0 });

  // listed again from the start (a carrier that ignores `since`): the batch ids are known
  await b.db.run(sql`delete from settings where key = 'share.listSince'`);
  expect(await sync(b, carrier)).toMatchObject({ received: 0, rejected: 0 });
});

test('a batch of an old key generation is rejected, logged without contents, never applied', async () => {
  const { a, b, carrier } = await pair2();
  await addWish(a, 'Secret bike');
  await sync(a, carrier);
  await b.db.update(shareHousehold).set({ keyGen: 2 }); // B moved on; A's batch is sealed with generation 1
  const warn = jest.spyOn(log, 'warn').mockImplementation(() => {});
  expect(await sync(b, carrier)).toMatchObject({ received: 0, rejected: 1 });
  expect(await wishes(b)).toEqual([]);
  expect(JSON.stringify(warn.mock.calls)).not.toMatch(/Secret|Bike/);
});

test('folder gone, auth required, offline: an error result, outbox and rows untouched', async () => {
  const { a, carrier } = await pair2();
  await addWish(a, 'Bike');
  const queued = (await a.db.select().from(shareOutbox)).length;
  for (const [err, code] of [[CarrierFolderGone, 'folder-gone'], [CarrierAuthRequired, 'auth'], [CarrierUnavailable, 'unavailable']] as const) {
    const bad: Carrier = { ...carrier, put: async () => { throw new err(); }, list: async () => { throw new err(); } };
    expect(await sync(a, bad)).toMatchObject({ error: code, sent: 0, received: 0 });
    expect(await a.db.select().from(shareOutbox)).toHaveLength(queued);
    expect(await wishes(a)).toHaveLength(1);
  }
  expect(await sync(a, carrier)).toMatchObject({ sent: queued }); // and it recovers
  expect(await a.db.select().from(shareOutbox)).toHaveLength(0);
});

test('a failed upload keeps its outbox rows', async () => {
  const { a, carrier } = await pair2();
  await addWish(a, 'Bike');
  const n = (await a.db.select().from(shareOutbox)).length;
  expect(await sync(a, { ...carrier, put: async () => { throw new CarrierUnavailable(); } })).toMatchObject({ error: 'unavailable', sent: 0 });
  expect(await a.db.select().from(shareOutbox)).toHaveLength(n);
});

test('more than maxRecordsPerSync records go over several runs, oldest first, in several batches, none lost', async () => {
  const { a, carrier } = await pair2();
  const h = (await on(a, () => getHousehold(a.db)))!;
  const max = config.limits.maxRecordsPerSync;
  const sid = await on(a, () => linkFor(a.db, 'wish', 1, NOW));
  const name = (i: number) => `f${String(i).padStart(5, '0')}`;
  await emitRecords(a.db, h, 'wish', sid, Array.from({ length: max + 5 }, (_, i) => [name(i), 'x'.repeat(40)] as [string, unknown]), NOW);
  const queued = (await a.db.select().from(shareOutbox)).map((r) => r.id);
  expect((await sync(a, carrier)).sent).toBe(max);
  expect([...carrier.files.keys()].filter((k) => k.startsWith(`members/${h.myMemberId}/`)).length).toBeGreaterThan(1);
  expect((await a.db.select().from(shareOutbox)).map((r) => r.id)).toEqual(queued.slice(max)); // the newest five wait
  expect((await sync(a, carrier)).sent).toBe(queued.length - max);
  expect(await a.db.select().from(shareOutbox)).toHaveLength(0);
}, 60000);

test('compaction: after 31 days the creator snapshots and drops covered batches; a fresh phone reading only the snapshot ends in the same state', async () => {
  const { a, b, carrier, lo } = await pair2();
  const bike = await addWish(a, 'Bike');
  const gone = await addWish(a, 'Gone');
  await sync(a, carrier); await sync(b, carrier);
  await a.db.update(wishlist).set({ label: 'Bike 2' }).where(eq(wishlist.id, bike));
  await on(a, () => recordLocalChange(a.db, 'wish', bike, { label: 'Bike 2' }, NOW));
  await on(a, () => recordLocalChange(a.db, 'wish', gone, 'deleted', NOW));
  await a.db.delete(wishlist).where(eq(wishlist.id, gone));
  await sync(a, carrier); await sync(b, carrier);
  expect([...carrier.files.keys()].some((k) => k.startsWith('snapshot-'))).toBe(false);

  const later = new Date(NOW.getTime() + 31 * 86_400_000);
  
  await sync(lo, carrier, later);
  const names = [...carrier.files.keys()];
  expect(names.filter((k) => k.startsWith('snapshot-'))).toHaveLength(1);
  expect(names.filter((k) => k.startsWith('members/'))).toEqual([]);

  const c = phone(); // paired after the compaction: it reads the snapshot and nothing else
  await pairInto(a, c, carrier, later);
  expect(await sync(c, carrier, later)).toMatchObject({ rejected: 0 });
  const state = async (p: Phone) => {
    const roster = new Set((await p.db.select().from(shareMembers)).map((m) => m.id));
    return {
      wishes: await wishes(p),
      fields: (await p.db.select().from(shareFields)).filter((f) => !roster.has(f.shareId)).map((f) => `${f.shareId}/${f.field}/${f.hlc}`).sort(),
    };
  };
  const sb = await state(b), sc = await state(c);
  expect(sc.wishes.map((w) => w.label)).toEqual(['Bike 2']);
  expect(sc.wishes).toEqual(sb.wishes);
  expect(sc.fields).toEqual(sb.fields);
  expect(await c.db.select().from(shareLinks)).toHaveLength(2); // the live wish and the tombstone of the deleted one
});

test('only the lowest member id compacts', async () => {
  const { lo, hi, carrier } = await pair2();
  const later = new Date(NOW.getTime() + 31 * 86_400_000);
  const loId = (await on(lo, () => getHousehold(lo.db)))!.myMemberId;
  await hi.db.update(shareMembers).set({ lastSeenAt: later.toISOString() }).where(eq(shareMembers.id, loId)); // lo is around
  expect(await on(hi, () => compactIfDue(hi.db, carrier, later))).toBe(false);
  expect(await on(lo, () => compactIfDue(lo.db, carrier, later))).toBe(true);
});

test('compaction waits: not due inside 30 days', async () => {
  const { a, carrier } = await pair2();
  expect(await on(a, () => compactIfDue(a.db, carrier, new Date(NOW.getTime() + 29 * 86_400_000)))).toBe(false);
});

test('a member offline for 40 days uploads old records: compaction in the same run keeps the file and the creator applies it', async () => {
  const { lo, hi, carrier } = await pair2();
  await addWish(hi, 'Old edit'); // recorded at NOW, uploaded 40 days later
  const later = new Date(NOW.getTime() + 40 * 86_400_000);
  expect((await sync(hi, carrier, later)).sent).toBeGreaterThan(1);
  await sync(lo, carrier, later);
  expect([...carrier.files.keys()].filter((k) => k.startsWith('snapshot-'))).toHaveLength(1); // compaction ran
  const hiId = (await on(hi, () => getHousehold(hi.db)))!.myMemberId;
  expect([...carrier.files.keys()].some((k) => k.startsWith(`members/${hiId}/`))).toBe(true); // the late upload stays
  expect((await wishes(lo)).map((w) => w.label)).toEqual(['Old edit']);
});

test('a delete the phone applied stays a tombstone: it survives compaction and a snapshot, and a stale edit from an offline phone cannot revive the row anywhere', async () => {
  const { lo, hi, carrier } = await pair2(); // hi deletes, lo applies and compacts
  const id = await addWish(hi, 'Doomed');
  await sync(hi, carrier); await sync(lo, carrier);
  expect(await wishes(lo)).toHaveLength(1);
  await on(hi, () => recordLocalChange(hi.db, 'wish', id, 'deleted', NOW));
  await hi.db.delete(wishlist).where(eq(wishlist.id, id));
  await sync(hi, carrier);
  await sync(lo, carrier);
  expect(await wishes(lo)).toEqual([]);
  const tomb = (await lo.db.select().from(shareLinks)).filter((l) => l.deletedHlc);
  expect(tomb).toHaveLength(1); // kept on the phone that applied the delete

  const later = new Date(NOW.getTime() + 31 * 86_400_000);
  await sync(lo, carrier, later); // lo compacts
  expect([...carrier.files.keys()].filter((k) => k.startsWith('members/'))).toEqual([]);
  const c = phone();
  await pairInto(lo, c, carrier, later);
  await sync(c, carrier, later); // reads only lo's snapshot
  expect(await wishes(c)).toEqual([]);
  expect((await c.db.select().from(shareLinks)).filter((l) => l.deletedHlc).map((l) => l.shareId)).toEqual(tomb.map((l) => l.shareId));

  // D was offline: its edit is older than the delete
  const h = (await on(lo, () => getHousehold(lo.db)))!;
  const stale = { id: 'stale1', entity: { type: 'wish' as const, shareId: tomb[0].shareId }, field: 'label', value: 'Revived', hlc: { wall: NOW.getTime() - 1000, counter: 0, member: 'd'.repeat(32) }, author: 'd'.repeat(32), keyGen: 1 };
  const key = (await on(lo, () => loadKeys(lo.db))).get(1)!;
  await carrier.put(`members/${'d'.repeat(32)}/x.kch`, encodeBatch([stale], key, { householdId: h.id, keyGen: 1, batchId: 'abababababababababababababababab' }));
  for (const p of [c, lo, hi]) {
    expect(await sync(p, carrier, later)).toMatchObject({ rejected: 0 }); // the stale file was read, not refused
    expect(await wishes(p)).toEqual([]);
  }
});

// ---- gate fix round, lane 3 ----

/** n phones in one household (wish on), the first is the creator; all paired over one carrier. */
async function pairN(n: number) {
  const a = phone(), carrier = memoryCarrier();
  await on(a, () => createHousehold(a.db, 'Home', 'Sam', NOW));
  await on(a, () => setSharedType(a.db, 'wish', true));
  const others: Phone[] = [];
  for (let i = 1; i < n; i++) {
    const p = phone();
    await pairInto(a, p, carrier, new Date(NOW.getTime() + 60_000 * i));
    others.push(p);
  }
  const idOf = async (p: Phone) => (await on(p, () => getHousehold(p.db)))!.myMemberId;
  return { a, others, carrier, idOf };
}
const labels = async (p: Phone) => (await wishes(p)).map((w) => w.label);

test('R-B (C1/S4): a lagging member\'s pending edit is sealed with the new generation after a rotation, and the others apply it', async () => {
  const { a, others: [b, c], carrier, idOf } = await pairN(3);
  await addWish(b, 'Lag edit'); // still in B's outbox
  const cId = await idOf(c);
  await on(a, () => removeMember(a.db, cId, carrier, NOW));
  expect((await sync(b, carrier)).sent).toBeGreaterThan(0);
  await sync(a, carrier);
  expect(await labels(a)).toEqual(['Lag edit']);
});

test('R-B (C2): a member that was offline during a rotation still reads the batches written under the old key before it adopts the new one', async () => {
  const { a, others: [b, c, d], carrier, idOf } = await pairN(4);
  await addWish(b, 'Before removal');
  await sync(b, carrier); // sealed with generation 1
  const cId = await idOf(c);
  await on(a, () => removeMember(a.db, cId, carrier, NOW));
  await sync(a, carrier); // the removal record, generation 2
  await sync(d, carrier);
  expect(await labels(d)).toEqual(['Before removal']);
  expect((await on(d, () => getHousehold(d.db)))!.keyGen).toBe(2);
  expect((await d.db.select().from(shareMembers)).find((m) => m.removedAt)).toBeDefined(); // the gen-2 removal record was read too
});

test('R-B: an old-key batch of a removed member is dropped by a phone already on the new generation', async () => {
  const { a, others: [, c], carrier, idOf } = await pairN(3);
  const cId = await idOf(c);
  await on(a, () => removeMember(a.db, cId, carrier, NOW));
  await addWish(c, 'From removed'); // C does not know yet; it uploads under generation 1
  await sync(c, carrier);
  expect(await sync(a, carrier)).toMatchObject({ rejected: 1 }); // a's own fresh snapshot is read back too (member records recount as applied)
  expect(await labels(a)).toEqual([]);
});

test('S9: the household keys are read once per receive, not once per downloaded file', async () => {
  const { a, others: [b], carrier } = await pairN(2);
  for (let i = 0; i < 12; i++) { await addWish(a, `W${i}`); await sync(a, carrier); } // 12 batch files
  mockReads.length = 0;
  await sync(b, carrier);
  expect(mockReads.filter((k) => k.startsWith('share.key.')).length).toBeLessThanOrEqual(3);
  expect((await wishes(b)).length).toBe(12);
});

test('a received batch marks its author as seen (what compaction uses to pick the compactor)', async () => {
  const { a, others: [b], carrier, idOf } = await pairN(2);
  await addWish(b, 'x');
  await sync(b, carrier);
  await sync(a, carrier, new Date(NOW.getTime() + 5000));
  const m = (await a.db.select().from(shareMembers)).find((x) => x.lastSeenAt);
  expect(m?.lastSeenAt).toBe(new Date(NOW.getTime() + 5000).toISOString());
  expect(m?.id).toBe(await idOf(b));
});

test('C12: a batch that changes nothing counts as zero received', async () => {
  const { a, others: [b], carrier, idOf } = await pairN(2);
  await addWish(a, 'Bike');
  await sync(a, carrier);
  expect((await sync(b, carrier)).received).toBeGreaterThan(0);
  const aId = await idOf(a);
  const [name] = [...carrier.files.keys()].filter((k) => k.startsWith(`members/${aId}/`));
  const keys = await on(b, () => loadKeys(b.db));
  const h = (await on(b, () => getHousehold(b.db)))!;
  const first = decodeBatch(carrier.files.get(name)!.bytes, keys, h.id) as { records: any[] };
  await carrier.put(`members/${aId}/9999999999999-00001.kch`, encodeBatch(first.records, keys.get(1)!, { householdId: h.id, keyGen: 1, batchId: 'f'.repeat(32) }));
  expect(await sync(b, carrier)).toMatchObject({ received: 0, rejected: 0 });
});

test('C3: after a rotation the compactor writes a snapshot under the new generation at once', async () => {
  const { a, others: [b, c], carrier } = await pairN(3);
  const ids = await Promise.all([a, b, c].map(async (p) => ({ p, id: (await on(p, () => getHousehold(p.db)))!.myMemberId })));
  ids.sort((x, y) => x.id.localeCompare(y.id));
  await on(ids[0].p, () => removeMember(ids[0].p.db, ids[2].id, carrier, NOW));
  expect([...carrier.files.keys()].some((k) => k.startsWith('snapshot-'))).toBe(true); // removeMember writes it itself (not a manual carrier)
  await sync(ids[0].p, carrier); // no 31 days have passed
  const snap = [...carrier.files.keys()].find((k) => k.startsWith('snapshot-'));
  expect(snap).toBeDefined();
  const bytes = carrier.files.get(snap!)!.bytes;
  expect(new DataView(bytes.buffer, bytes.byteOffset).getUint32(21)).toBe(2);
  await sync(ids[0].p, carrier);
  expect([...carrier.files.keys()].filter((k) => k.startsWith('snapshot-'))).toHaveLength(1); // not again on the next run
});

test('C11: the compactor is the lowest id among the members seen within the period, not a lowest id that went silent', async () => {
  const { a, others: [b, c], carrier } = await pairN(3);
  const rows = await Promise.all([a, b, c].map(async (p) => ({ p, id: (await on(p, () => getHousehold(p.db)))!.myMemberId })));
  rows.sort((x, y) => x.id.localeCompare(y.id));
  const [lo, mid, hi] = rows;
  for (let i = 0; i < 2; i++) for (const p of [a, b, c]) await sync(p, carrier); // every phone knows the whole roster
  const later = new Date(NOW.getTime() + 40 * 86_400_000);
  const seenAt = (who: typeof lo, whom: typeof lo, t: Date | null) => who.p.db.update(shareMembers).set({ lastSeenAt: t?.toISOString() ?? null }).where(eq(shareMembers.id, whom.id));
  for (const who of [mid, hi]) { await seenAt(who, lo, null); await seenAt(who, mid, later); await seenAt(who, hi, later); }
  expect(await on(hi.p, () => compactIfDue(hi.p.db, carrier, later))).toBe(false); // mid is the lowest one still around
  expect(await on(mid.p, () => compactIfDue(mid.p.db, carrier, later))).toBe(true);
});

/** A header-valid batch sealed with a generation this phone does not hold. */
const futureBatch = async (p: Phone, gen: number, batchId: string) => {
  const h = (await on(p, () => getHousehold(p.db)))!;
  return encodeBatch([], new Uint8Array(32).fill(7), { householdId: h.id, keyGen: gen, batchId });
};

test('S5: a file sealed with a key that never arrives stops being retried after 5 tries and no longer blocks compaction', async () => {
  const { a, carrier } = await pairN(2);
  await carrier.put('members/' + 'e'.repeat(32) + '/0000000000001-00001.kch', await futureBatch(a, 9, 'a'.repeat(32)));
  const get = jest.spyOn(carrier, 'get');
  for (let i = 0; i < 7; i++) await sync(a, carrier);
  expect(get).toHaveBeenCalledTimes(5);
  const later = new Date(NOW.getTime() + 31 * 86_400_000);
  await sync(a, carrier, later);
  expect([...carrier.files.keys()].some((k) => k.startsWith('snapshot-'))).toBe(true); // complete again: compaction ran
});

test('S5: ... or after 7 days', async () => {
  const { a, carrier } = await pairN(2);
  await carrier.put('members/' + 'e'.repeat(32) + '/0000000000001-00001.kch', await futureBatch(a, 9, 'a'.repeat(32)));
  const get = jest.spyOn(carrier, 'get');
  await sync(a, carrier);
  await sync(a, carrier, new Date(NOW.getTime() + 8 * 86_400_000));
  await sync(a, carrier, new Date(NOW.getTime() + 9 * 86_400_000));
  expect(get).toHaveBeenCalledTimes(2);
});

test('S5: a bogus newest snapshot name does not hide the real snapshot, and is not downloaded again', async () => {
  const { a, others: [b, c], carrier } = await pairN(3);
  const rows = await Promise.all([a, b, c].map(async (p) => ({ p, id: (await on(p, () => getHousehold(p.db)))!.myMemberId })));
  rows.sort((x, y) => x.id.localeCompare(y.id));
  const [lo, mid, hi] = rows.map((r) => r.p); // lo compacts, hi writes, mid never synced
  await addWish(hi, 'Kept');
  await sync(hi, carrier);
  await sync(lo, carrier);
  const later = new Date(NOW.getTime() + 31 * 86_400_000);
  await sync(lo, carrier, later); // the snapshot
  for (const k of [...carrier.files.keys()]) if (k.startsWith('members/')) carrier.files.delete(k); // only the snapshot carries it now
  await carrier.put('snapshot-9999999999999-99999.kch', new TextEncoder().encode('junk'));
  const get = jest.spyOn(carrier, 'get');
  await sync(mid, carrier, later);
  await sync(mid, carrier, later);
  expect(get.mock.calls.filter(([n]) => n === 'snapshot-9999999999999-99999.kch')).toHaveLength(1);
  expect(await labels(mid)).toEqual(['Kept']);
});

test('S8: orphan links are cleared in one pass per type, however many there are', async () => {
  const { a, carrier } = await pairN(1);
  const live = await addWish(a, 'Live');
  const orphans = Array.from({ length: 700 }, (_, i) => ({ entityType: 'wish', localId: 10_000 + i, shareId: i.toString(16).padStart(32, '0') }));
  for (let i = 0; i < orphans.length; i += 100) await a.db.insert(shareLinks).values(orphans.slice(i, i + 100));
  await sync(a, carrier);
  const left = await a.db.select().from(shareLinks);
  expect(left.map((l) => l.localId)).toEqual([live]);
});

/** A carrier like OneDrive: file times to the second (several files share one), `since` strictly greater. */
function isoCarrier(): Carrier {
  const files = new Map<string, { bytes: Uint8Array; modified: string }>();
  return {
    id: 'iso',
    async put(name, bytes) { files.set(name, { bytes: bytes.slice(), modified: '2026-10-04T10:00:00.000Z' }); },
    async list(prefix, since) { return [...files].filter(([k, v]) => k.startsWith(prefix) && (!since || v.modified > since)).map(([name, v]) => ({ name, modified: v.modified })); },
    async get(name) { return files.get(name)!.bytes.slice(); },
  };
}

test('S11: a file that appears with the same timestamp as the last one read is still read (re-list from 5 minutes back)', async () => {
  const a = phone(), b = phone(), carrier = isoCarrier();
  await on(a, () => createHousehold(a.db, 'Home', 'Sam', NOW));
  await on(a, () => setSharedType(a.db, 'wish', true));
  await pairInto(a, b, carrier, new Date(NOW.getTime() + 60_000));
  await addWish(a, 'One');
  await sync(a, carrier);
  await sync(b, carrier); // cursor now at the one-second timestamp
  await addWish(a, 'Two');
  await sync(a, carrier); // same timestamp again
  await sync(b, carrier);
  expect(await labels(b)).toEqual(['One', 'Two']);
});

test('C3 (rotator): the phone that rotated, even when it is not the compactor, writes the new-generation snapshot at its next sync, and a member invited right after reads it', async () => {
  const { a, others: [b, c], carrier } = await pairN(3);
  const rows = await Promise.all([a, b, c].map(async (p) => ({ p, id: (await on(p, () => getHousehold(p.db)))!.myMemberId })));
  rows.sort((x, y) => x.id.localeCompare(y.id));
  const [, victim, rotator] = rows; // the highest id is never the compactor
  for (let i = 0; i < 2; i++) for (const r of rows) await sync(r.p, carrier); // rosters converge, baseline generation 1
  await addWish(rotator.p, 'Bike');
  await sync(rotator.p, carrier);
  await on(rotator.p, () => removeMember(rotator.p.db, victim.id, carrier, NOW));
  await sync(rotator.p, carrier);
  const e = phone();
  await pairInto(rotator.p, e, carrier, new Date(NOW.getTime() + 600_000));
  await sync(e, carrier);
  expect(await labels(e)).toEqual(['Bike']);
});

test('writeSnapshotNow writes under the current generation without any due check', async () => {
  const { a, carrier } = await pairN(1);
  expect(await on(a, () => writeSnapshotNow(a.db, carrier, NOW))).toBe(true);
  expect([...carrier.files.keys()].filter((k) => k.startsWith('snapshot-'))).toHaveLength(1);
});

test('integration: removeMember on a cloud carrier writes the generation-2 snapshot immediately', async () => {
  const { a, others: [, c], carrier, idOf } = await pairN(3);
  await on(a, async () => removeMember(a.db, await idOf(c), carrier, NOW));
  expect([...carrier.files.keys()].filter((k) => k.startsWith('snapshot-'))).toHaveLength(1);
});

test('integration: switching a type on with 3 existing wishes, one sync sends all three as created', async () => {
  const a = phone(), carrier = memoryCarrier();
  await on(a, () => createHousehold(a.db, 'Home', 'Sam', NOW));
  for (const label of ['One', 'Two', 'Three']) await a.db.insert(wishlist).values({ label, amountCents: 100, createdAt: 'x', decideAfter: 'x', status: 'parked' });
  await on(a, () => setSharedType(a.db, 'wish', true));
  await sync(a, carrier);
  const created = await a.db.select().from(shareFields).where(sql`${shareFields.field} = '_created'`);
  expect(created).toHaveLength(3);
  expect((await a.db.select().from(shareOutbox))).toHaveLength(0);
});

test('a phone that wrote a snapshot does not read it back: received 0 and no download', async () => {
  const { a, others: [, c], carrier, idOf } = await pairN(3);
  await on(a, async () => removeMember(a.db, await idOf(c), carrier, NOW));
  const get = jest.spyOn(carrier, 'get');
  expect(await sync(a, carrier)).toMatchObject({ received: 0, rejected: 0 });
  expect(get.mock.calls.filter(([n]) => String(n).startsWith('snapshot-'))).toHaveLength(0);
});
