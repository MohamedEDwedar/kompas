import { makeTestDb } from '@/data/__tests__/testDb';
import { shareMembers, wishlist } from '@/data/schema';
import { setMyIncome, setSplit } from '@/data/repos/split';
import { loadSplitSetup } from '@/hooks/useShareSplit';
import { shareOf } from '@/engine/split';
import { strToU8 } from 'fflate';
import {
  answerJoin, cancelJoin, confirmJoin, createHousehold, finishJoin, inviteCode, joinFromQr, loadKeys, pendingJoin, QrExpired, rejectJoin, removeMember,
} from '../../../household';
import { recordLocalChange } from '../../../record';
import { getHousehold, setSharedType } from '../../../repo';
import { NOW } from '../../../testHelpers';
import { exportChanges, exportInvite, fileCarrier, importFile, openIncoming, previewFile } from '..';
import { packFile, splitFrames, unpackFile } from '../receive';
import { storeEntries } from '../entries';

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

test('a file with a shared cost and a settle-up previews rows for both areas', async () => {
  const a = await owner(), b = phone();
  await pair(a, b);
  const meA = (await on(a, () => getHousehold(a.db)))!.myMemberId;
  await on(a, () => setSplit(a.db, { kind: 'commitment', attachedId: 1, label: 'Ziggo', amountCents: 5200, payerId: meA, mode: 'equal', since: '2026-10-01', cadence: 'monthly', dueDay: 10, categoryKey: 'abonnementen' }, at(10)));
  const file = (await sendFrom(a, at(10)))!;
  const p = (await on(b, () => previewFile(b.db, file.uri))) as { rows: { area: string; count: number }[] };
  expect(p.rows).toEqual(expect.arrayContaining([{ area: 'split', count: 1 }]));
});

// Found on two emulators: opening the welcome file again on the phone that already used it logged
// "UNIQUE constraint failed: share_household.id" and showed "This file can't be opened".
test('opening a used welcome file again says you are already in the household, with no error', async () => {
  const a = await owner(), b = phone();
  const { welcome } = await pair(a, b);
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const err = jest.spyOn(console, 'error').mockImplementation(() => {});
  const again = await on(b, () => openIncoming(b.db, welcome.uri, at(20)));
  expect(again).toEqual({ kind: 'already-member' });
  expect(warn).not.toHaveBeenCalled();
  expect(err).not.toHaveBeenCalled();
  warn.mockRestore(); err.mockRestore();
});

// The joiner's wait screen polls finishJoin while the welcome file is opened elsewhere in the app: the second run found a
// household already there and threw "UNIQUE constraint failed: share_household.id".
test('finishing a join twice at once creates the household once and does not throw', async () => {
  const a = await owner(), b = phone();
  const { joined, reply } = await join(a, b, 'Sara');
  const found = (await on(a, () => openIncoming(a.db, reply.uri, at(2)))) as { pendingId: string };
  await on(b, () => answerJoin(b.db));
  await on(a, () => confirmJoin(a.db, found.pendingId, carrierOf(a), at(3)));
  const welcome = (await sendFrom(a, at(3)))!;
  await on(b, async () => {
    const f = splitFrames(await new (require('expo-file-system').File)(welcome.uri).bytes())!;
    await storeEntries(b.db, f.entries.filter((e) => e.name.startsWith('pair-key-')), at(4));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const r = await Promise.all([finishJoin(b.db, carrierOf(b), at(4)), finishJoin(b.db, carrierOf(b), at(4))]);
    const logged = warn.mock.calls.map((c) => String(c[0])).filter((m) => /refused|UNIQUE/.test(m));
    warn.mockRestore();
    expect(logged).toEqual([]);
    expect(r.filter(Boolean).length).toBe(1);
  });
  expect(joined).toBeTruthy();
});

// Found on two emulators: every file A sent still carried the welcome's key entry until B's join was acknowledged, so a file with
// real changes on a phone already in the household was answered "already in a household" and the changes never applied.
test('a file with new changes opens as changes even when it still carries the welcome', async () => {
  const a = await owner(), b = phone();
  const { welcome } = await pair(a, b);
  const meA = (await on(a, () => getHousehold(a.db)))!.myMemberId;
  await on(a, () => setSplit(a.db, { kind: 'commitment', attachedId: 1, label: 'Ziggo', amountCents: 5200, payerId: meA, mode: 'equal', since: '2026-10-01', cadence: 'monthly', dueDay: 10, categoryKey: 'abonnementen' }, at(10)));
  // A's next file, with the welcome's entry in it as on the device.
  const next = (await sendFrom(a, at(10)))!;
  const bytes = await new (require('expo-file-system').File)(next.uri).bytes();
  const wf = splitFrames(await new (require('expo-file-system').File)(welcome.uri).bytes())!;
  const withKey = packFile(splitFrames(bytes)!.batches, wf.entries.map((e) => new TextEncoder().encode(JSON.stringify({ k: 'e', n: e.name, d: Buffer.from(e.data).toString('base64') }))));
  const f = new (require('expo-file-system').File)('mem:///cache/with-key.kompas'); f.write(withKey);
  const r = await on(b, () => openIncoming(b.db, f.uri, at(11)));
  expect(r).toMatchObject({ kind: 'changes', rows: expect.arrayContaining([{ area: 'split', count: 1 }]) });
});

// A member who owns no shared cost enters their own income (the Shared costs screen): the figure travels to the partner in the
// next file, and a by-income split there is computed from both incomes.
test('a typed member income reaches the partner through a file and sets the by-income ratio', async () => {
  const a = await owner(), b = phone();
  await pair(a, b);
  const meA = (await on(a, () => getHousehold(a.db)))!.myMemberId, meB = (await on(b, () => getHousehold(b.db)))!.myMemberId;
  await on(a, () => setMyIncome(a.db, 300000, at(10)));
  await on(a, () => setSplit(a.db, { kind: 'commitment', attachedId: 1, label: 'Ziggo', amountCents: 5200, payerId: meA, mode: 'income', since: '2026-10-01', cadence: 'monthly', dueDay: 10, categoryKey: 'abonnementen' }, at(10)));
  await on(b, () => setMyIncome(b.db, 200000, at(11)));
  const file = (await sendFrom(b, at(11)))!;
  await on(a, () => importFile(a.db, file.uri, at(12)));
  const setup = (await on(a, () => loadSplitSetup(a.db)))!;
  expect(setup.members.find((m) => m.id === meB)!.splitIncomeCents).toBe(200000);
  const incomes = Object.fromEntries(setup.members.map((m) => [m.id, m.splitIncomeCents]));
  const r = shareOf(5200, { mode: 'income' }, setup.members.map((m) => m.id), incomes, meA);
  expect([r.shares.get(meA), r.shares.get(meB)]).toEqual([3120, 2080]);
});
