import fs from 'fs';
import path from 'path';
import { makeTestDb } from '@/data/__tests__/testDb';
import { shareHousehold, shareOutbox, wishlist } from '@/data/schema';
import { log } from '@/lib/log';
import { recordLocalChange } from '../../../record';
import { getHousehold } from '../../../repo';
import { runShareSync, withShareLock } from '../../../sync';
import { NOW, on, pair2, type Phone } from '../../../testHelpers';
import { memoryCarrier } from '../../memory';
import { createWifiCarrier } from '..';
import { challenge, hashPrefix, hello, newNonce, parseChallenge, proof, proofMsg } from '../protocol';
import { socketConn } from '../native';
import { FakeLan, secrets } from '@/test-utils/fakeLan';

jest.mock('@/integrations/secrets/registry', () => { const m = (() => {
  const stores = () => require('@/test-utils/fakeLan').secrets.getStore() ?? require('../../../testHelpers').phoneStore();
  return {
    getSecret: async (k: string) => stores().get(k) ?? null,
    setSecret: async (k: string, v: string) => { stores().set(k, v); },
    deleteSecret: async (k: string) => { stores().delete(k); },
  };
})(); return { secretStore: () => ({ get: m.getSecret, set: m.setSecret, delete: m.deleteSecret }) }; });

const as = <T,>(p: Phone, fn: () => Promise<T>): Promise<T> => secrets.run(p.store, () => on(p, fn));
const wishes = (p: Phone) => p.db.select({ label: wishlist.label }).from(wishlist).orderBy(wishlist.label).then((r) => r.map((w) => w.label));
const addWish = async (p: Phone, label: string) => {
  const id = (await p.db.insert(wishlist).values({ label, amountCents: 100, createdAt: 'x', decideAfter: 'x', status: 'parked' }).returning({ id: wishlist.id }))[0].id;
  await as(p, () => recordLocalChange(p.db, 'wish', id, 'created', NOW));
};
const fast = { browseMs: 5, challengeMs: 500, exchangeMs: 5000 };
const mk = (lan: FakeLan, p: Phone, over: Partial<typeof fast> & { maxConns?: number } = {}) => createWifiCarrier({ net: lan.net(p), now: () => NOW, limits: { ...fast, ...over } });
const householdOf = async (p: Phone) => (await as(p, () => getHousehold(p.db)))!;
/** The phone that was connected to applies after the connector returns: wait for what the test expects. */
const settle = async (ok: () => Promise<boolean>) => { for (let i = 0; i < 100 && !(await ok()); i++) await new Promise((r) => setTimeout(r, 10)); };

async function twoPhones(over = {}) {
  const { a, b } = await pair2();
  const lan = new FakeLan();
  const ca = mk(lan, a, over), cb = mk(lan, b, over);
  await as(a, () => ca.start(a.db));
  await as(b, () => cb.start(b.db));
  return { a, b, lan, ca, cb };
}

afterEach(() => jest.restoreAllMocks());

test('two paired phones exchange the records the other lacks and converge', async () => {
  const { a, b, ca } = await twoPhones();
  await addWish(a, 'Bike');
  await addWish(b, 'Tent');
  const r = await as(a, () => ca.syncNow());
  expect(r).toMatchObject({ peers: 1, rejected: 0 });
  expect(r.sent).toBeGreaterThan(0);
  expect(r.received).toBeGreaterThan(0);
  await settle(async () => (await wishes(b)).length === 2);
  expect(await wishes(a)).toEqual(['Bike', 'Tent']);
  expect(await wishes(b)).toEqual(['Bike', 'Tent']);
});

test('a second exchange sends nothing the peer already has', async () => {
  const { a, b, ca } = await twoPhones();
  await addWish(a, 'Bike');
  await as(a, () => ca.syncNow());
  await settle(async () => (await wishes(b)).length === 1);
  const again = await as(a, () => ca.syncNow());
  expect(await wishes(b)).toEqual(['Bike']);
  expect(again.received).toBe(0);
  expect(again.sent).toBe(0);
});

test('an exchange never touches the outbox, and the applied areas are reported', async () => {
  const { a, b, lan } = await twoPhones();
  const onApplied = jest.fn();
  const cb2 = createWifiCarrier({ net: lan.net(b), now: () => NOW, limits: fast, onApplied });
  await addWish(a, 'Bike');
  const before = await a.db.select().from(shareOutbox);
  expect(before.length).toBeGreaterThan(0);
  await as(b, () => cb2.start(b.db));
  const r = await as(b, () => cb2.syncNow());
  expect(r.received).toBeGreaterThan(0);
  expect(await a.db.select().from(shareOutbox)).toEqual(before);
  expect(onApplied).toHaveBeenCalledWith(expect.any(Set));
});

test('Review Focus 1: a stranger that advertises the household hash and has no key learns nothing', async () => {
  const { a, lan, ca } = await twoPhones();
  await addWish(a, 'Secret plan');
  const h = await householdOf(a);
  const s = lan.stranger(hashPrefix(h.id), (n) => (n === 1 ? challenge(newNonce()) : n === 2 ? proofMsg('0'.repeat(64)) : null));
  await as(a, () => ca.syncNow());
  expect(s.sawFields()).toEqual(['h']);
  // what the stranger got from a: the hello and the proof over its own challenge, then nothing
  expect(s.got.length).toBe(2);
  expect(new TextDecoder().decode(s.got[0])).not.toContain('Secret');
  expect(s.got.every((m) => m.length <= 256)).toBe(true);
});

test('Review Focus 1: a stranger connecting to a gets a challenge, fails it and receives no further bytes', async () => {
  const { a, lan } = await twoPhones();
  await addWish(a, 'Secret plan');
  const h = await householdOf(a);
  const svc = lan.services.find((s) => s.name !== 'stranger')!;
  const c = lan.rawConnect(svc.host, svc.port);
  await c.send(hello(hashPrefix(h.id), h.keyGen, newNonce()));
  expect(parseChallenge((await c.receive())!)).not.toBeNull();
  await c.send(proofMsg(proof('init', new Uint8Array(32).fill(1), hashPrefix(h.id), h.keyGen, newNonce(), newNonce())));
  expect(await c.receive()).toBeNull(); // closed, no frame after the challenge
  expect(c.bytesIn).toBe(challenge(newNonce()).length);
  expect(await wishes(a)).toEqual(['Secret plan']); // nothing was applied either
});

test('a peer on another key generation is refused cleanly and logged without contents', async () => {
  const { a, b, ca } = await twoPhones();
  await addWish(a, 'Bike');
  await b.db.update(shareHousehold).set({ keyGen: 2 });
  b.store.set('share.key.2', b.store.get('share.key.1')!);
  const warn = jest.spyOn(log, 'warn');
  const r = await as(a, () => ca.syncNow());
  expect(r).toMatchObject({ peers: 1, sent: 0, received: 0 });
  expect(await wishes(b)).toEqual([]);
  expect(warn).toHaveBeenCalledWith('share: nearby peer refused', { reason: 'generation' });
  expect(JSON.stringify(warn.mock.calls)).not.toContain('Bike');
});

test('a phone with another household is not even a candidate; one that lies about the hash is refused', async () => {
  const { a, lan } = await twoPhones();
  const stranger = lan.stranger('deadbeef');
  const r = await as(a, () => createWifiCarrier({ net: lan.net(a), now: () => NOW, limits: fast }).syncNow());
  expect(r.peers).toBe(0);
  expect(stranger.got).toEqual([]);
  const svc = lan.services.find((s) => s.name !== 'stranger')!;
  const c = lan.rawConnect(svc.host, svc.port);
  await c.send(hello('deadbeef', 1, newNonce()));
  expect(await c.receive()).toBeNull();
});

test('a replayed hello (same nonce) is refused', async () => {
  const { a, lan } = await twoPhones();
  const h = await householdOf(a);
  const svc = lan.services.find((s) => s.name !== 'stranger')!;
  const msg = hello(hashPrefix(h.id), h.keyGen, newNonce());
  const first = lan.rawConnect(svc.host, svc.port);
  await first.send(msg);
  expect(await first.receive()).not.toBeNull();
  first.close();
  const second = lan.rawConnect(svc.host, svc.port);
  await second.send(msg);
  expect(await second.receive()).toBeNull();
});

test('stop() stops advertising, listening and browsing; with no household start does nothing', async () => {
  const { lan, ca, cb, a } = await twoPhones();
  expect(lan.services.length).toBe(2);
  expect(lan.services.every((s) => Object.keys(s.txt).join() === 'h' && s.txt.h.length === 8)).toBe(true);
  ca.stop(); cb.stop();
  expect(lan.services).toEqual([]);
  expect(lan.listeners.size).toBe(0);
  expect(lan.browsers.size).toBe(0);
  expect(await as(a, () => ca.syncNow())).toMatchObject({ peers: 0, sent: 0 });
  const lone = makeTestDb();
  await secrets.run(new Map(), () => mk(lan, { ...lone, store: new Map() }).start(lone.db));
  expect(lan.services).toEqual([]);
  expect(lan.listeners.size).toBe(0);
});

test('caps before the challenge: connections, time and bytes', async () => {
  const { lan } = await twoPhones({ maxConns: 1, challengeMs: 60 });
  const svc = lan.services.find((s) => s.name !== 'stranger')!;
  const first = lan.rawConnect(svc.host, svc.port); // holds the one slot, says nothing
  const second = lan.rawConnect(svc.host, svc.port);
  expect(await second.receive()).toBeNull(); // over the connection cap
  const t0 = Date.now();
  expect(await first.receive()).toBeNull(); // the challenge window closed it
  expect(Date.now() - t0).toBeLessThan(2000);
  await new Promise((r) => setTimeout(r, 30)); // the slot is free again
  const big = lan.rawConnect(svc.host, svc.port);
  await big.send(new Uint8Array(300));
  expect(await big.receive()).toBeNull(); // a frame over 256 bytes before the challenge: closed
});

test('a Wi-Fi apply and a runShareSync never interleave: they share one lock', async () => {
  const order: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const slow = { ...memoryCarrier(), list: async () => { order.push('sync-list'); await gate; return []; } };
  const { a } = await pair2();
  const sync = as(a, () => runShareSync(a.db, slow, NOW));
  await new Promise((r) => setTimeout(r, 20));
  const wifi = withShareLock(async () => { order.push('wifi'); });
  await new Promise((r) => setTimeout(r, 20));
  expect(order).not.toContain('wifi'); // wifi waits while the sync holds the lock
  release();
  await sync; await wifi;
  expect(order.indexOf('wifi')).toBe(order.length - 1);
});

test('only native.ts names the two native modules', () => {
  const dir = path.resolve(__dirname, '../../..'); // src/sharing
  const hits: string[] = [];
  const walk = (d: string) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
    const p = path.join(d, e.name);
    if (e.isDirectory()) return e.name === '__tests__' ? undefined : walk(p);
    if (/(require\(|from )['"]react-native-(zeroconf|tcp-socket)/.test(fs.readFileSync(p, 'utf8'))) hits.push(path.relative(dir, p).split(path.sep).join('/'));
  });
  walk(dir);
  expect(hits).toEqual(['carriers/wifi/native.ts']);
});

describe('socketConn framing', () => {
  const fake = () => {
    const h: Record<string, (...a: any[]) => void> = {};
    return { on: (ev: string, fn: (...a: any[]) => void) => { h[ev] = fn; }, write: jest.fn((_d: Uint8Array, _e: undefined, cb: (e?: Error) => void) => cb()), destroy: jest.fn(), emit: (ev: string, ...a: any[]) => h[ev](...a) };
  };
  const wire = (...msgs: Uint8Array[]) => Uint8Array.from(msgs.flatMap((m) => [0, 0, m.length >> 8, m.length & 255, ...m]));

  test('whole messages come out of arbitrary chunks, in order', async () => {
    const s = fake();
    const c = socketConn(s);
    const bytes = wire(Uint8Array.from([1, 2, 3]), Uint8Array.from([4]));
    const got = c.receive(10);
    s.emit('data', bytes.subarray(0, 2)); s.emit('data', bytes.subarray(2, 6)); s.emit('data', bytes.subarray(6));
    expect(await got).toEqual(Uint8Array.from([1, 2, 3]));
    expect(await c.receive(10)).toEqual(Uint8Array.from([4]));
  });

  test('a frame over the limit closes the connection; send prefixes the length', async () => {
    const s = fake();
    const c = socketConn(s);
    const got = c.receive(256);
    s.emit('data', wire(new Uint8Array(300)));
    expect(await got).toBeNull();
    expect(s.destroy).toHaveBeenCalled();
    const s2 = fake();
    await socketConn(s2).send(Uint8Array.from([9, 9]));
    expect(Array.from(s2.write.mock.calls[0][0])).toEqual([0, 0, 0, 2, 9, 9]);
  });

  test('a larger frame queued behind a small one waits for the reader to raise the limit', async () => {
    const s = fake();
    const c = socketConn(s);
    const got = c.receive(256);
    s.emit('data', wire(new Uint8Array(10), new Uint8Array(400)));
    expect((await got)!.length).toBe(10);
    expect((await c.receive(1024))!.length).toBe(400);
  });

  test('the peer closing resolves a pending receive with null', async () => {
    const s = fake();
    const c = socketConn(s);
    const got = c.receive();
    s.emit('close');
    expect(await got).toBeNull();
  });
});

describe('fix round 1', () => {
  test('the initiator returns only after the peer applied: no waiting needed, and sent counts what was confirmed', async () => {
    const { a, b, ca } = await twoPhones();
    await addWish(a, 'Bike');
    const r = await as(a, () => ca.syncNow());
    expect(await wishes(b)).toEqual(['Bike']); // already applied when syncNow returns
    expect(r.sent).toBeGreaterThan(0);
  });

  test('without the peer\'s ack, nothing counts as sent', async () => {
    const { a, b, lan } = await twoPhones({ exchangeMs: 300 });
    const ca = mk(lan, a, { exchangeMs: 300 });
    // b's side never answers with an ack frame
    const real = lan.net(b);
    const deaf = { ...real, listen: (on: (c: import('../net').Conn) => void) => real.listen((c) => on({ ...c, send: (m: Uint8Array) => (m[0] === 4 && m.length === 1 ? Promise.resolve() : c.send(m)), receive: c.receive, close: c.close })) };
    lan.listeners.clear();
    lan.services.length = 0;
    await as(b, () => createWifiCarrier({ net: deaf, now: () => NOW, limits: fast }).start(b.db));
    await addWish(a, 'Bike');
    const warn = jest.spyOn(log, 'warn');
    await as(a, () => ca.start(a.db));
    const r = await as(a, () => ca.syncNow());
    expect(r.sent).toBe(0);
    expect(warn).toHaveBeenCalledWith('share: nearby peer did not confirm', { records: expect.any(Number) });
  });

  test('a connect that finishes after its timeout is closed', async () => {
    const { a, b, lan } = await twoPhones();
    void b;
    const real = lan.net(a);
    const closes: jest.Mock[] = [];
    const slow = { ...real, connect: async (h: string, p: number) => {
      await new Promise((r) => setTimeout(r, 120));
      const c = await real.connect(h, p);
      const close = jest.fn(c.close);
      closes.push(close);
      return { ...c, close };
    } };
    const ca = createWifiCarrier({ net: slow, now: () => NOW, limits: { ...fast, challengeMs: 40 } });
    await as(a, () => ca.start(a.db));
    const r = await as(a, () => ca.syncNow());
    expect(r.peers).toBe(0);
    await settle(async () => closes.length > 0);
    await new Promise((res) => setTimeout(res, 20));
    expect(closes[0]).toHaveBeenCalled();
  });
});
