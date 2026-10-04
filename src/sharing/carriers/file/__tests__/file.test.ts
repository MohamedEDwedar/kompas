import { makeTestDb } from '@/data/__tests__/testDb';
import { wishlist } from '@/data/schema';
import { memoryCarrier } from '../../memory';
import { decodeBatch } from '../../../batch';
import { confirmJoin, confirmPairing, createHousehold, inviteCode, joinFromQr, loadKeys, pendingJoin } from '../../../household';
import { recordLocalChange } from '../../../record';
import { getHousehold, setSharedType } from '../../../repo';
import { NOW } from '../../../testHelpers';
import { exportChanges, importFile } from '..';
import { unpackFile } from '../receive';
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
jest.mock('@/integrations/secrets/secureStore', () => ({
  getSecret: async (k: string) => mockStore.get(k) ?? null,
  setSecret: async (k: string, v: string) => { mockStore.set(k, v); },
  deleteSecret: async (k: string) => { mockStore.delete(k); },
}));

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
  expect(await importInto(b, file!.uri)).toMatchObject({ applied: 0, alreadySeen: first.applied });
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

test('Send changes back carries only what the sender wrote', async () => {
  const { a, b } = await twoPairedPhones();
  await addWish(a, 'Bike');
  await importInto(b, (await exportOf(a))!.uri);
  await addWish(b, 'Tent');
  const back = (await exportOf(b))!;
  const h = (await on(b, () => getHousehold(b.db)))!;
  const keys = await on(b, () => loadKeys(b.db));
  const records = unpackFile(mockFiles.get(back.uri)!)!.flatMap((x) => { const d = decodeBatch(x, keys, h.id); return 'records' in d ? d.records : []; });
  expect(records.map((r) => `${r.entity.type}:${r.field}`)).toContain('wish:label');
  expect(records.every((r) => r.author === h.myMemberId)).toBe(true); // a's own records are not echoed back to a
});

test('nothing in the outbox: null', async () => {
  const { b } = await twoPairedPhones();
  expect(await exportOf(b)).toBeNull();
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
