import { makeTestDb } from '@/data/__tests__/testDb';
import { shareInboxSeen, wishlist } from '@/data/schema';
import { memoryCarrier } from '../../memory';
import { confirmJoin, confirmPairing, createHousehold, inviteCode, joinFromQr, pendingJoin } from '../../../household';
import { recordLocalChange } from '../../../record';
import { getHousehold, setSharedType } from '../../../repo';
import { GOT_LIMIT, readStatus } from '../../../syncState';
import { NOW } from '../../../testHelpers';
import { exportChanges, importFile } from '..';
import { packFile, splitFrames } from '../receive';

// The file says which batches this phone has applied, and a file back that names what was sent last is the only proof that the other phone has it (C8, SyncLine).
const mockFiles = new Map<string, Uint8Array>();
jest.mock('expo-file-system', () => {
  const uriOf = (p: any[]) => p.map((x) => (typeof x === 'string' ? x : x.uri)).join('/').replace(/([^:])\/+/g, '$1/');
  class File {
    uri: string;
    constructor(...p: any[]) { this.uri = uriOf(p); }
    write(b: Uint8Array) { mockFiles.set(this.uri, b.slice()); }
    async bytes() { const b = mockFiles.get(this.uri); if (!b) throw new Error('missing'); return b.slice(); }
  }
  class Directory { uri: string; exists = true; constructor(...p: any[]) { this.uri = uriOf(p); } create() {} }
  return { File, Directory, Paths: { cache: { uri: 'mem:///cache' } } };
});
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn(async () => {}) }));
let mockStore = new Map<string, string>();
jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({
  get: async (k: string) => mockStore.get(k) ?? null,
  set: async (k: string, v: string) => { mockStore.set(k, v); },
  delete: async (k: string) => { mockStore.delete(k); },
}) }));

type Phone = ReturnType<typeof makeTestDb> & { store: Map<string, string> };
const phone = (): Phone => ({ ...makeTestDb(), store: new Map() });
const on = <T,>(p: Phone, fn: () => Promise<T>): Promise<T> => { mockStore = p.store; return fn(); };
const min = (n: number) => new Date(NOW.getTime() + n * 60_000);
const addWish = async (p: Phone, label: string) => {
  const id = (await p.db.insert(wishlist).values({ label, amountCents: 100, createdAt: 'x', decideAfter: 'x', status: 'parked' }).returning({ id: wishlist.id }))[0].id;
  await on(p, () => recordLocalChange(p.db, 'wish', id, 'created', NOW));
};
const send = async (p: Phone, at: Date) => (await on(p, () => exportChanges(p.db, at, async () => {})))!.uri;
const open = (p: Phone, uri: string, at: Date) => on(p, () => importFile(p.db, uri, at));
const idOf = async (p: Phone) => (await getHousehold(p.db))!.myMemberId;
const enc = (o: unknown) => new TextEncoder().encode(JSON.stringify(o));

async function pair() {
  const a = phone(), b = phone(), carrier = memoryCarrier();
  await on(a, () => createHousehold(a.db, 'Home', 'Sam', NOW));
  await on(a, () => setSharedType(a.db, 'wish', true));
  const inv = await on(a, () => inviteCode(a.db, NOW));
  const joined = await on(b, () => joinFromQr(b.db, inv.qrPayload, 'Sara', carrier, NOW));
  const pend = await on(a, () => pendingJoin(a.db, carrier, NOW));
  await on(a, () => confirmJoin(a.db, pend!.pendingId, carrier, NOW));
  await on(b, () => confirmPairing(b.db, joined.code, carrier, NOW));
  await on(b, () => setSharedType(b.db, 'wish', true));
  return { a, b, sara: await idOf(b) };
}
beforeEach(() => mockFiles.clear());

test('only a file of hers that names what I sent last says that she has it, from when that file was opened here', async () => {
  const { a, b, sara } = await pair();
  expect(await readStatus(a.db)).toMatchObject({ sent: null, peers: new Map() });
  await addWish(a, 'Bike');
  const first = await send(a, min(1));
  const { ids, at } = (await readStatus(a.db)).sent!;
  expect([ids.length, at]).toEqual([1, min(1).toISOString()]);

  await open(a, await send(b, min(2)), min(3)); // she made it before she opened mine
  expect((await readStatus(a.db)).peers.get(sara)).toEqual({ got: [], at: min(3).toISOString() });

  await open(b, first, min(4));
  const back = await send(b, min(5));
  await open(a, back, min(6));
  expect((await readStatus(a.db)).peers.get(sara)).toEqual({ got: ids, at: min(6).toISOString() });
  await open(a, back, min(90)); // the same file again: nothing new was heard
  expect((await readStatus(a.db)).peers.get(sara)!.at).toBe(min(6).toISOString());

  await addWish(a, 'Tent');
  await send(a, min(91));
  const { sent, peers } = await readStatus(a.db);
  expect(sent!.ids.every((id) => peers.get(sara)!.got!.includes(id))).toBe(false); // what she has is not what went out last
});

test('two files of mine: she opened only the older one, then the newer; an older file of hers opened late takes nothing back', async () => {
  const { a, b, sara } = await pair();
  await addWish(a, 'Bike');
  const one = await send(a, min(1)), two = await send(a, min(2));
  const has = async () => { const s = await readStatus(a.db); return s.sent!.ids.every((id) => s.peers.get(sara)?.got?.includes(id)); };
  await open(b, one, min(3));
  const old = await send(b, min(4));
  await open(b, two, min(5));
  await open(a, await send(b, min(6)), min(7));
  expect(await has()).toBe(true);
  await open(a, old, min(8));
  expect(await has()).toBe(true);
});

test('what stands in the clear in a file is checked: other shapes are nothing, a long list is cut, and only a member counts', async () => {
  const { a, b, sara } = await pair();
  await addWish(b, 'Bike');
  const batches = splitFrames(mockFiles.get(await send(b, min(1)))!)!.batches;
  const got = (v: unknown) => splitFrames(packFile(batches, [enc({ k: 'from', m: sara, got: v })]))!.got;
  const id = (n: number) => n.toString(16).padStart(32, '0');
  expect([got(undefined), got('abc'), got({ length: 3 })]).toEqual([null, null, null]); // a version that does not say
  expect(got([id(1), 5, null, 'x', 'A'.repeat(32), { a: 1 }, id(3)])).toEqual([id(1), id(3)]);
  expect(got(Array.from({ length: 5000 }, (_, i) => id(i)))).toHaveLength(GOT_LIMIT);

  const from = async (m: string) => { mockFiles.set('mem://x', packFile(batches, [enc({ k: 'from', m, got: [] })])); await open(a, 'mem://x', min(2)); return [...(await readStatus(a.db)).peers.keys()]; };
  expect(await from('f'.repeat(32))).toEqual([]); // nobody of this household
  expect(await from(await idOf(a))).toEqual([]); // my own file
  expect(await from(sara)).toEqual([sara]); // the first of hers that is known, although the batch in it was applied before
});

test('a file for the pairing alone was no file of shared things: nothing was sent', async () => {
  const p = phone();
  expect(await on(p, () => exportChanges(p.db, NOW, async () => {}))).toBeNull();
  expect((await readStatus(p.db)).sent).toBeNull();
});

test('the list in the file is of the newest batches, and never longer than a file can hold', async () => {
  const { b } = await pair();
  for (let i = 0; i < GOT_LIMIT + 20; i++) await b.db.insert(shareInboxSeen).values({ batchId: i.toString(16).padStart(32, '0'), appliedAt: min(i).toISOString() });
  const got = splitFrames(mockFiles.get(await send(b, min(1)))!)!.got!;
  expect(got).toHaveLength(GOT_LIMIT);
  expect(got[0]).toBe((GOT_LIMIT + 19).toString(16).padStart(32, '0'));
});
