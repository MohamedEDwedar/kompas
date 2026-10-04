import { makeTestDb } from '@/data/__tests__/testDb';
import { shareMembers, wishlist } from '@/data/schema';
import { setSplit } from '@/data/repos/split';
import { strToU8 } from 'fflate';
import {
  answerJoin, cancelJoin, confirmJoin, createHousehold, inviteCode, joinFromQr, loadKeys, pendingJoin, QrExpired, rejectJoin, removeMember,
} from '../../../household';
import { recordLocalChange } from '../../../record';
import { getHousehold, setSharedType } from '../../../repo';
import { NOW } from '../../../testHelpers';
import { exportChanges, exportInvite, fileCarrier, importFile, openIncoming, previewFile } from '..';
import { packFile, unpackFile } from '../receive';

// Pairing and key rotation over the share file alone (spec section 2: the pairing carrier is the sync channel, a share file
// included). The file carrier queues what `put` gives it, every export writes the queue into the .kompas file, and opening a
// file stores its entries in an inbox that `list` and `get` read, so the pairing code runs unchanged.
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
const carrierOf = (p: Phone) => fileCarrier(p.db);
const send = async () => {};
const sendFrom = (p: Phone, at = NOW) => on(p, () => exportChanges(p.db, at, send));
const names = async (p: Phone) => (await p.db.select().from(shareMembers)).filter((m) => !m.removedAt).map((m) => m.name).sort();
const labels = async (p: Phone) => (await p.db.select({ l: wishlist.label }).from(wishlist)).map((w) => w.l);
const at = (min: number) => new Date(NOW.getTime() + min * 60_000);

async function owner() {
  const a = phone();
  await on(a, () => createHousehold(a.db, 'Home', 'Sam', NOW));
  await on(a, () => setSharedType(a.db, 'wish', true));
  return a;
}
/** B scans A's invite and sends the reply file. */
async function join(a: Phone, b: Phone, name: string, now = at(1)) {
  const inv = await on(a, () => inviteCode(a.db, now));
  const joined = await on(b, () => joinFromQr(b.db, inv.qrPayload, name, carrierOf(b), now));
  const reply = (await sendFrom(b, now))!;
  return { inv, joined, reply };
}
const pair = async (a: Phone, b: Phone, name = 'Sara') => {
  const { joined, reply } = await join(a, b, name);
  const found = (await on(a, () => openIncoming(a.db, reply.uri, at(2)))) as { kind: 'join-request'; code: string; pendingId: string; name: string };
  await on(b, () => answerJoin(b.db));
  await on(a, () => confirmJoin(a.db, found.pendingId, carrierOf(a), at(3)));
  const welcome = (await sendFrom(a, at(3)))!;
  const opened = await on(b, () => openIncoming(b.db, welcome.uri, at(4)));
  return { joined, reply, found, welcome, opened };
};

beforeEach(() => mockFiles.clear());

// Found on two emulators: a file carrying a shared cost made the import sheet crash (the sheet has no row for the split area),
// which showed "This file can't be opened". The preview names only the areas the sheet can draw; shared costs are not one of them.
test('a file with a shared cost previews only areas the import sheet has a row for, and still applies', async () => {
  const a = await owner(), b = phone();
  await pair(a, b);
  const meA = (await on(a, () => getHousehold(a.db)))!.myMemberId;
  await on(a, () => setSplit(a.db, { kind: 'commitment', attachedId: 1, label: 'Ziggo', amountCents: 5200, payerId: meA, mode: 'equal', since: '2026-10-01', cadence: 'monthly', dueDay: 10, categoryKey: 'abonnementen' }, at(10)));
  const file = (await sendFrom(a, at(10)))!;
  const p = await on(b, () => previewFile(b.db, file.uri));
  expect(p).not.toHaveProperty('error');
  const rows = (p as { rows: { area: string }[] }).rows;
  expect(rows.map((r) => r.area).filter((x) => !['list', 'wish', 'purchase', 'goal', 'task'].includes(x))).toEqual([]);
  expect(await on(b, () => importFile(b.db, file.uri, at(11)))).toMatchObject({ applied: expect.any(Number) });
});
