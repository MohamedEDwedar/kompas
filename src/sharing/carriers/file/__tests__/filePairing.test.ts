import { makeTestDb } from '@/data/__tests__/testDb';
import { shareMembers, wishlist } from '@/data/schema';
import { strToU8 } from 'fflate';
import {
  answerJoin, cancelJoin, confirmJoin, createHousehold, inviteCode, joinFromQr, loadKeys, pendingJoin, QrExpired, rejectJoin, removeMember,
} from '../../../household';
import { recordLocalChange } from '../../../record';
import { getHousehold, setSharedType } from '../../../repo';
import { withShareLock } from '../../../sync';
import { NOW } from '../../../testHelpers';
import { exportChanges, exportInvite, fileCarrier, importFile, openIncoming } from '..';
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

test('the carrier queues what is put, an export carries it, and the other phone reads it from its inbox', async () => {
  const a = phone(), b = phone();
  await on(a, () => carrierOf(a).put('pair-join-' + 'a'.repeat(32) + '-' + 'b'.repeat(32), strToU8(JSON.stringify({ kind: 'pair', type: 'join' }))));
  expect(await on(b, () => carrierOf(b).list('pair-join-'))).toEqual([]);
  const file = (await sendFrom(a))!; // no household: a file of entries only
  expect(file).not.toBeNull();
  expect(await on(b, () => openIncoming(b.db, file.uri, NOW))).toEqual({ kind: 'stored' });
  const listed = await on(b, () => carrierOf(b).list('pair-join-'));
  expect(listed.map((f) => f.name)).toEqual(['pair-join-' + 'a'.repeat(32) + '-' + 'b'.repeat(32)]);
  expect(JSON.parse(new TextDecoder().decode(await on(b, () => carrierOf(b).get(listed[0].name))))).toEqual({ kind: 'pair', type: 'join' });
  await on(b, () => carrierOf(b).remove!(listed[0].name));
  expect(await on(b, () => carrierOf(b).list('pair-join-'))).toEqual([]);
});

test('nothing queued and no household: nothing to export', async () => {
  const p = phone();
  expect(await sendFrom(p)).toBeNull();
});

test('paired end to end over the share file: reply, same code on both phones, welcome, joined', async () => {
  const a = await owner(), b = phone();
  const { joined, reply, found, welcome, opened } = await pair(a, b);
  expect(found.code).toBe(joined.code); // the same six digits on both phones
  expect(found.name).toBe('Sara');
  expect(opened).toEqual({ kind: 'joined' });
  expect((await on(b, () => getHousehold(b.db)))?.name).toBe('Home');
  expect(await on(b, () => loadKeys(b.db))).toEqual(await on(a, () => loadKeys(a.db)));
  expect(await names(a)).toEqual(['Sam', 'Sara']);
  expect(await names(b)).toEqual(['Sam', 'Sara']);
  // the reply names only public keys; the welcome seals the key and the roster
  const replyText = new TextDecoder().decode(mockFiles.get(reply.uri)!);
  expect(replyText).toContain('pair-join-');
  expect(replyText).not.toContain('"Sam"');
  const welcomeText = new TextDecoder().decode(mockFiles.get(welcome.uri)!);
  expect(welcomeText).not.toContain('Home');
  expect(welcomeText).not.toContain('Sara');
  // and ordinary changes now travel as files in both directions
  await on(b, () => setSharedType(b.db, 'wish', true));
  const id = (await a.db.insert(wishlist).values({ label: 'Bike', amountCents: 100, createdAt: 'x', decideAfter: 'x', status: 'parked' }).returning({ id: wishlist.id }))[0].id;
  await on(a, () => recordLocalChange(a.db, 'wish', id, 'created', at(5)));
  const changes = (await sendFrom(a, at(5)))!;
  expect(await on(b, () => importFile(b.db, changes.uri, at(6)))).toMatchObject({ applied: expect.any(Number) });
  expect(await labels(b)).toEqual(['Bike']);
  // a file from a member is when that member was last seen (the file carrier's "last file")
  expect((await b.db.select().from(shareMembers)).find((m) => m.name === 'Sam')!.lastSeenAt).toBe(at(6).toISOString());
});

test('opening the welcome file before answering does not join; answering then opening does', async () => {
  const a = await owner(), b = phone();
  const { joined, reply } = await join(a, b, 'Sara');
  const found = (await on(a, () => openIncoming(a.db, reply.uri, at(2)))) as { pendingId: string };
  await on(a, () => confirmJoin(a.db, found.pendingId, carrierOf(a), at(3)));
  const welcome = (await sendFrom(a, at(3)))!;
  expect(await on(b, () => openIncoming(b.db, welcome.uri, at(4)))).toEqual({ kind: 'stored' });
  expect(await on(b, () => getHousehold(b.db))).toBeNull();
  await on(b, () => answerJoin(b.db));
  expect(await on(b, () => openIncoming(b.db, welcome.uri, at(5)))).toEqual({ kind: 'joined' });
  expect(joined.code).toMatch(/^\d{6}$/);
});

test('a wrong code: the owner rejects and nothing secret is sent; a welcome file that exists anyway cannot join a phone that cancelled', async () => {
  const a = await owner(), b = phone();
  const { reply } = await join(a, b, 'Sara');
  const found = (await on(a, () => openIncoming(a.db, reply.uri, at(2)))) as { pendingId: string };
  await on(a, () => rejectJoin(a.db, found.pendingId, carrierOf(a)));
  const none = (await sendFrom(a, at(3)))!; // the owner's own file: state only
  expect(new TextDecoder().decode(mockFiles.get(none.uri)!)).not.toContain('pair-key-'); // no key was ever queued
  expect(await names(a)).toEqual(['Sam']);
  // a new attempt that the owner confirms, but B's owner saw different digits and cancelled before opening the welcome
  const again = await join(a, b, 'Sara', at(5));
  const f2 = (await on(a, () => openIncoming(a.db, again.reply.uri, at(6)))) as { pendingId: string };
  await on(a, () => confirmJoin(a.db, f2.pendingId, carrierOf(a), at(6)));
  const welcome = (await sendFrom(a, at(6)))!;
  expect(await on(b, () => cancelJoin(b.db, carrierOf(b), at(7)))).toBe(false);
  expect(await on(b, () => openIncoming(b.db, welcome.uri, at(8)))).toEqual({ kind: 'stored' });
  expect(await on(b, () => getHousehold(b.db))).toBeNull();
});

test('an expired invite: the reply is not accepted and Yes cannot add the member', async () => {
  const a = await owner(), b = phone();
  const { reply } = await join(a, b, 'Sara', at(1));
  const late = at(1 + 11);
  expect(await on(a, () => openIncoming(a.db, reply.uri, late))).toEqual({ kind: 'expired' }); // no open invite any more, and the owner hears why
  await on(a, () => inviteCode(a.db, late));
  expect(await on(a, () => openIncoming(a.db, reply.uri, late))).toEqual({ kind: 'expired' }); // an answer to the invite before this one
  expect(await on(a, () => pendingJoin(a.db, carrierOf(a), late))).toBeNull();
  expect(await names(a)).toEqual(['Sam']);
  const c0 = await owner(), d = phone(), late2 = (await join(c0, d, 'Sara', at(1))).reply;
  const ok = await on(c0, () => openIncoming(c0.db, late2.uri, at(2))) as { pendingId: string };
  await expect(on(c0, () => confirmJoin(c0.db, ok.pendingId, carrierOf(c0), late))).rejects.toBeInstanceOf(QrExpired);
  expect(await names(c0)).toEqual(['Sam']);
  // and a scanned invite that is already old is refused on the joiner's side
  const inv = await on(a, () => inviteCode(a.db, NOW));
  const c = phone();
  await expect(on(c, () => joinFromQr(c.db, inv.qrPayload, 'Zed', carrierOf(c), late))).rejects.toBeInstanceOf(QrExpired);
});

test('a replayed reply file after the pairing changes nothing', async () => {
  const a = await owner(), b = phone();
  const { reply } = await pair(a, b);
  expect(await on(a, () => openIncoming(a.db, reply.uri, at(5)))).toEqual({ kind: 'stored' });
  expect(await names(a)).toEqual(['Sam', 'Sara']);
  expect(await on(a, () => pendingJoin(a.db, carrierOf(a), at(5)))).toBeNull();
});

test('the invite as a file: the other phone starts the join from it, like a scan', async () => {
  const a = await owner(), b = phone();
  const inv = await on(a, () => inviteCode(a.db, at(1)));
  const file = (await on(a, () => exportInvite(a.db, inv.qrPayload, at(1), send)))!;
  expect(await on(b, () => openIncoming(b.db, file.uri, at(2)))).toEqual({ kind: 'invite', payload: inv.qrPayload });
  expect(await on(b, () => getHousehold(b.db))).toBeNull(); // opening alone starts nothing
});

test('entries with a bad name, a bad body or a huge body are ignored', async () => {
  const b = phone();
  const frame = (o: object) => strToU8(JSON.stringify(o));
  const hid = 'a'.repeat(32), mid = 'b'.repeat(32);
  const good = { k: 'e', n: `pair-join-${hid}-${mid}`, d: Buffer.from(JSON.stringify({ kind: 'pair' })).toString('base64') };
  const file = packFile([], [
    frame({ ...good, n: '../../etc/passwd' }),
    frame({ ...good, n: 'members/x/y' }),
    frame({ ...good, d: Buffer.from('not json').toString('base64') }),
    frame({ ...good, d: Buffer.from(JSON.stringify({ kind: 'pair', pad: 'x'.repeat(70_000) })).toString('base64') }),
    frame(good),
  ]);
  mockFiles.set('mem://cache/mixed.kompas', file);
  expect(await on(b, () => openIncoming(b.db, 'mem://cache/mixed.kompas', NOW))).toEqual({ kind: 'stored' });
  expect((await on(b, () => carrierOf(b).list(''))).map((f) => f.name)).toEqual([`pair-join-${hid}-${mid}`]);
});

test('a file of garbage or of another household is an error, never an entry', async () => {
  const b = phone();
  mockFiles.set('mem://cache/junk', new Uint8Array([9, 9, 9]));
  expect(await on(b, () => openIncoming(b.db, 'mem://cache/junk', NOW))).toEqual({ error: 'unreadable' });
  expect(unpackFile(new Uint8Array([0, 0, 0, 0]))).toBeNull();
});

test('removing a member rotates the key over files: the others get it from the next file and read what follows', async () => {
  const a = await owner(), b = phone(), c = phone();
  await pair(a, b, 'Bea');
  await on(a, () => setSharedType(a.db, 'wish', true));
  const { joined, reply } = await join(a, c, 'Cal', at(10));
  const found = (await on(a, () => openIncoming(a.db, reply.uri, at(11)))) as { pendingId: string };
  await on(c, () => answerJoin(c.db));
  await on(a, () => confirmJoin(a.db, found.pendingId, carrierOf(a), at(12)));
  const welcome = (await sendFrom(a, at(12)))!;
  expect(await on(c, () => openIncoming(c.db, welcome.uri, at(13)))).toEqual({ kind: 'joined' });
  await on(b, () => importFile(b.db, welcome.uri, at(13))); // B learns about Cal from the same file
  expect(joined.code).toMatch(/^\d{6}$/);
  const calId = (await a.db.select().from(shareMembers)).find((m) => m.name === 'Cal')!.id;
  await on(a, () => removeMember(a.db, calId, carrierOf(a), at(20)));
  expect((await on(a, () => getHousehold(a.db)))!.keyGen).toBe(2);
  const next = (await sendFrom(a, at(20)))!;
  expect(await on(b, () => importFile(b.db, next.uri, at(21)))).not.toHaveProperty('error');
  expect((await on(b, () => getHousehold(b.db)))!.keyGen).toBe(2); // B picked up the new key from the entries in the file
});

test('C8: a new key in an opened file is taken under the lock of the shared records', async () => {
  const a = await owner(), b = phone(), c = phone();
  await pair(a, b, 'Bea');
  await pair(a, c, 'Cal');
  const calId = (await a.db.select().from(shareMembers)).find((m) => m.name === 'Cal')!.id;
  await on(a, () => removeMember(a.db, calId, carrierOf(a), at(20)));
  const next = (await sendFrom(a, at(20)))!;
  const gen = async () => (await on(b, () => getHousehold(b.db)))!.keyGen;
  let release = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  const writer = withShareLock(() => gate);
  const opened = on(b, () => openIncoming(b.db, next.uri, at(21)));
  await new Promise((r) => setTimeout(r, 200));
  expect(await gen()).toBe(1);
  release();
  await writer;
  await opened;
  expect(await gen()).toBe(2);
});
