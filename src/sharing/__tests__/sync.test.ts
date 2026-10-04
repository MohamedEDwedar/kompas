import { eq, sql } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { shareFields, shareHousehold, shareLinks, shareMembers, shareOutbox, wishlist } from '@/data/schema';
import { log } from '@/lib/log';
import { encodeBatch } from '../batch';
import { memoryCarrier } from '../carriers/memory';
import { CarrierAuthRequired, CarrierFolderGone, CarrierUnavailable, type Carrier } from '../carriers/types';
import { compactIfDue } from '../compact';
import { loadKeys, confirmJoin, confirmPairing, createHousehold, inviteCode, joinFromQr, pendingJoin } from '../household';
import { emitRecords, recordLocalChange } from '../record';
import { getHousehold, linkFor, setSharedType } from '../repo';
import { runShareSync } from '../sync';
import { NOW } from '../testHelpers';
import config from '../../../config/sharing.json';

let mockStore = new Map<string, string>();
jest.mock('@/integrations/secrets/secureStore', () => ({
  getSecret: async (k: string) => mockStore.get(k) ?? null,
  setSecret: async (k: string, v: string) => { mockStore.set(k, v); },
  deleteSecret: async (k: string) => { mockStore.delete(k); },
}));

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
  expect((await sync(b, carrier)).received).toBe(first.sent);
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

test('a batch of an old key generation from a removed member is rejected, logged without contents, never applied', async () => {
  const { a, b, carrier } = await pair2();
  await addWish(a, 'Secret bike');
  await sync(a, carrier);
  await b.db.update(shareHousehold).set({ keyGen: 2 }); // B moved on; A's batch is sealed with generation 1
  await b.db.run(sql`update share_members set removed_at = 'x' where id != (select my_member_id from share_household)`); // and A was removed (a lagging active member's batch would apply)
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
    expect((await sync(p, carrier, later)).received).toBeGreaterThanOrEqual(1); // it did arrive
    expect(await wishes(p)).toEqual([]);
  }
});
