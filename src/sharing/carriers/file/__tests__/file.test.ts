import { makeTestDb } from '@/data/__tests__/testDb';
import { eq } from 'drizzle-orm';
import { shareLinks, shareOutbox, wishlist } from '@/data/schema';
import { memoryCarrier } from '../../memory';
import { decodeBatch, encodeBatch } from '../../../batch';
import { confirmJoin, confirmPairing, createHousehold, inviteCode, joinFromQr, loadKeys, pendingJoin } from '../../../household';
import { recordLocalChange } from '../../../record';
import { getHousehold, setSharedType } from '../../../repo';
import { withShareLock } from '../../../sync';
import { NOW } from '../../../testHelpers';
import { exportChanges, importFile } from '..';
import { importBytes, packFile, unpackFile } from '../receive';
import { registry } from '../../registry';
import type { Carrier } from '../../types';
import config from '../../../../../config/sharing.json';
import appJson from '../../../../../app.json';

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
const addWish = async (p: Phone, label: string) => {
  const id = (await p.db.insert(wishlist).values({ label, amountCents: 100, createdAt: 'x', decideAfter: 'x', status: 'parked' }).returning({ id: wishlist.id }))[0].id;
  await on(p, () => recordLocalChange(p.db, 'wish', id, 'created', NOW));
};
const labels = async (p: Phone) => (await p.db.select({ l: wishlist.label }).from(wishlist)).map((w) => w.l);
const exportOf = (p: Phone) => on(p, () => exportChanges(p.db, NOW, async () => {}));
const importInto = (p: Phone, uri: string) => on(p, () => importFile(p.db, uri, NOW));

async function twoPairedPhones() {
  const a = phone(), b = phone(), carrier: Carrier = memoryCarrier();
  await on(a, () => createHousehold(a.db, 'Home', 'Sam', NOW));
  await on(a, () => setSharedType(a.db, 'wish', true));
  const later = new Date(NOW.getTime() + 60_000);
  const inv = await on(a, () => inviteCode(a.db, later));
  const joined = await on(b, () => joinFromQr(b.db, inv.qrPayload, 'Sara', carrier, later));
  const pend = await on(a, () => pendingJoin(a.db, carrier, later));
  await on(a, () => confirmJoin(a.db, pend!.pendingId, carrier, later));
  await on(b, () => confirmPairing(b.db, joined.code, carrier, later));
  await on(b, () => setSharedType(b.db, 'wish', true));
  return { a, b };
}

beforeEach(() => mockFiles.clear());

test('export then import round-trips; the second import applies nothing', async () => {
  const { a, b } = await twoPairedPhones();
  await addWish(a, 'Bike');
  const file = await exportOf(a);
  expect(file).toMatchObject({ mime: 'application/x-kompas' });
  const first = await importInto(b, file!.uri);
  expect(first.applied).toBeGreaterThan(0);
  expect(await importInto(b, file!.uri)).toMatchObject({ applied: 0, alreadySeen: expect.any(Number) });
  expect(await labels(b)).toEqual(['Bike']);
});

test('C12: a file with new batch ids but nothing new applies nothing (the count is changes made, not records read)', async () => {
  const { a, b } = await twoPairedPhones();
  await addWish(a, 'Bike');
  const file = (await exportOf(a))!;
  await importInto(b, file.uri);
  const keys = await on(b, () => loadKeys(b.db));
  const h = (await on(b, () => getHousehold(b.db)))!;
  const again = unpackFile(mockFiles.get(file.uri)!)!.filter((f) => f[0] !== 0x7b).map((f, i) => {
    const d = decodeBatch(f, keys, h.id) as { records: any[] };
    return encodeBatch(d.records, keys.get(1)!, { householdId: h.id, keyGen: 1, batchId: String(i).padStart(32, 'c') });
  });
  mockFiles.set('mem:///again.kompas', packFile(again));
  const rr = await on(b, () => importBytes(b.db, packFile(again), NOW));
  expect(rr).toMatchObject({ applied: 0, alreadySeen: 0 });
});

test('C8: an opened file waits for whoever is writing shared records, then applies', async () => {
  const { a, b } = await twoPairedPhones();
  await addWish(a, 'Bike');
  const file = (await exportOf(a))!;
  let release = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  const writer = withShareLock(() => gate);
  const opened = importInto(b, file.uri);
  await new Promise((r) => setTimeout(r, 200));
  expect(await labels(b)).toEqual([]);
  release();
  await writer;
  expect((await opened).applied).toBeGreaterThan(0);
  expect(await labels(b)).toEqual(['Bike']);
});

test("another household's file is refused and changes nothing", async () => {
  const { a } = await twoPairedPhones();
  const stranger = phone();
  await on(stranger, () => createHousehold(stranger.db, 'Other', 'Zed', NOW));
  await on(stranger, () => setSharedType(stranger.db, 'wish', true));
  await addWish(stranger, 'X');
  expect(await importInto(a, (await exportOf(stranger))!.uri)).toMatchObject({ applied: 0, error: 'other-household' });
  expect(await labels(a)).toEqual([]);
});

const recordsOf = async (p: Phone, uri: string) => {
  const h = (await on(p, () => getHousehold(p.db)))!;
  const keys = await on(p, () => loadKeys(p.db));
  return unpackFile(mockFiles.get(uri)!)!.flatMap((x) => { const d = decodeBatch(x, keys, h.id); return 'records' in d ? d.records : []; });
};
const later = (h: number) => new Date(NOW.getTime() + h * 3_600_000);

test('Send changes back carries the sender state, and the outbox is empty after', async () => {
  const { a, b } = await twoPairedPhones();
  await addWish(a, 'Bike');
  await importInto(b, (await exportOf(a))!.uri);
  await addWish(b, 'Tent');
  const back = (await exportOf(b))!;
  expect((await recordsOf(b, back.uri)).map((r) => `${r.entity.type}:${r.field}`)).toContain('wish:label');
  expect(await b.db.select().from(shareOutbox)).toEqual([]);
  expect(await importInto(a, back.uri)).toMatchObject({ applied: expect.any(Number) });
  expect((await labels(a)).sort()).toEqual(['Bike', 'Tent']);
});

test('export twice with no edits: the same record count, and the outbox stays empty', async () => {
  const { a } = await twoPairedPhones();
  await addWish(a, 'Bike');
  const one = await recordsOf(a, (await exportOf(a))!.uri);
  expect(await a.db.select().from(shareOutbox)).toEqual([]);
  const two = await recordsOf(a, (await exportOf(a))!.uri);
  expect(two.length).toBe(one.length);
  expect(one.length).toBeGreaterThan(0);
});

test('importing a snapshot ends in the same state as applying every batch, tombstones included', async () => {
  const { a, b } = await twoPairedPhones();
  await addWish(a, 'Bike'); await addWish(a, 'Gone');
  const gone = (await a.db.select().from(wishlist).where(eq(wishlist.label, 'Gone')))[0].id;
  await on(a, () => recordLocalChange(a.db, 'wish', gone, 'deleted', later(1)));
  await a.db.delete(wishlist).where(eq(wishlist.id, gone));
  await importInto(b, (await exportOf(a))!.uri);
  expect(await labels(b)).toEqual(['Bike']);
  expect((await b.db.select().from(shareLinks)).filter((l) => l.deletedHlc)).toHaveLength(1); // the tombstone arrived
});

test('a stale snapshot never overwrites newer fields', async () => {
  const { a, b } = await twoPairedPhones();
  await addWish(a, 'Bike');
  const old = (await exportOf(a))!;
  const id = (await a.db.select().from(wishlist))[0].id;
  await a.db.update(wishlist).set({ label: 'Bike 2' }).where(eq(wishlist.id, id));
  await on(a, () => recordLocalChange(a.db, 'wish', id, { label: 'Bike 2' }, later(2)));
  await importInto(b, (await exportOf(a))!.uri);
  await importInto(b, old.uri);
  expect(await labels(b)).toEqual(['Bike 2']);
});

test('no household: null', async () => {
  expect(await on(phone(), async () => { const p = phone(); return exportChanges(p.db, NOW, async () => {}); })).toBeNull();
});

test('a corrupted file is unreadable and changes nothing', async () => {
  const { a, b } = await twoPairedPhones();
  await addWish(a, 'Bike');
  const file = (await exportOf(a))!;
  const bytes = mockFiles.get(file.uri)!.slice();
  bytes[bytes.length - 3] ^= 0xff; // inside the ciphertext
  mockFiles.set(file.uri, bytes);
  expect(await importInto(b, file.uri)).toMatchObject({ applied: 0, error: 'unreadable' });
  mockFiles.set('mem:///junk', new Uint8Array([1, 2, 3]));
  expect(await importInto(b, 'mem:///junk')).toMatchObject({ error: 'unreadable' });
  expect(await labels(b)).toEqual([]);
});

test('the registry lists the file carrier and hides a disabled one', () => {
  expect(registry.carriers().map((c) => c.id)).toEqual(['file']);
  expect(registry.carrierById('file')?.manual).toBe(true);
  expect(registry.carrierById('drive')).toBeUndefined();
  expect(config.carriers.find((c: { id: string }) => c.id === 'drive')).toMatchObject({ enabled: false });
});

test('app.json opens .kompas files and accepts the MIME', () => {
  const f = (appJson.expo.android as unknown as { intentFilters: { action: string; data: { mimeType: string }[] }[] }).intentFilters;
  const view = f.find((x) => x.action === 'VIEW')!;
  expect(view.data.some((d) => d.mimeType === 'application/x-kompas')).toBe(true);
  expect(JSON.stringify(view)).toContain('.kompas');
  expect(f.find((x) => x.action === 'SEND')!.data[0].mimeType).toBe('application/x-kompas');
});

test('integration: an export carries the rows that existed when the type was switched on', async () => {
  const { a, b } = await twoPairedPhones();
  for (const label of ['One', 'Two', 'Three']) await a.db.insert(wishlist).values({ label, amountCents: 100, createdAt: 'x', decideAfter: 'x', status: 'parked' });
  await on(a, () => setSharedType(a.db, 'wish', false));
  await on(a, () => setSharedType(a.db, 'wish', true));
  await importInto(b, (await exportOf(a))!.uri);
  expect((await labels(b)).sort()).toEqual(['One', 'Three', 'Two']);
});
