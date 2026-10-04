import fs from 'fs';
import path from 'path';
import { makeTestDb } from '@/data/__tests__/testDb';
import { shareHousehold, shareOutbox, wishlist } from '@/data/schema';
import { log } from '@/lib/log';
import { recordLocalChange } from '../../../record';
import { getHousehold } from '../../../repo';
import { loadKeys } from '../../../household';
import { addDays, amsterdamDay } from '@/lib/dateMath';
import { runShareSync, withShareLock } from '../../../sync';
import { NOW, on, pair2, type Phone } from '../../../testHelpers';
import { memoryCarrier } from '../../memory';
import { createWifiCarrier, msToAmsterdamMidnight } from '..';
import { challenge, dayTag, hello, newNonce, parseChallenge, proof, proofMsg } from '../protocol';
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
const carriers: ReturnType<typeof createWifiCarrier>[] = [];
const newCarrier = (o: Parameters<typeof createWifiCarrier>[0]) => { const c = createWifiCarrier(o); carriers.push(c); return c; };
const mk = (lan: FakeLan, p: Phone, over: Partial<typeof fast> & { maxConns?: number; maxPeers?: number } = {}) =>
  newCarrier({ net: lan.net(p), now: () => NOW, limits: { ...fast, ...over } });
/** The tag a phone advertises on `day` (the Amsterdam day of NOW unless given). */
const tagOf = async (p: Phone, day = amsterdamDay(NOW)) => dayTag((await as(p, () => loadKeys(p.db))).get((await householdOf(p)).keyGen)!, day);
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

// Every carrier is stopped when its test ends: a started one holds a timer to the next Amsterdam midnight (an in-band jest, as on a
// 2-core CI runner, would never exit), and a connection still open logs after the test is done.
afterEach(async () => {
  for (const c of carriers.splice(0)) c.stop();
  await new Promise((r) => setImmediate(r));
  jest.restoreAllMocks();
});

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
  const cb2 = newCarrier({ net: lan.net(b), now: () => NOW, limits: fast, onApplied });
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
  const s = lan.stranger(await tagOf(a), (n) => (n === 1 ? challenge(newNonce()) : n === 2 ? proofMsg('0'.repeat(64)) : null));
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
  await c.send(hello(await tagOf(a), h.keyGen, newNonce()));
  expect(parseChallenge((await c.receive())!)).not.toBeNull();
  await c.send(proofMsg(proof('init', new Uint8Array(32).fill(1), await tagOf(a), h.keyGen, newNonce(), newNonce())));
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
  const r = await as(a, () => newCarrier({ net: lan.net(a), now: () => NOW, limits: fast }).syncNow());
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
  const msg = hello(await tagOf(a), h.keyGen, newNonce());
  const first = lan.rawConnect(svc.host, svc.port);
  await first.send(msg);
  expect(await first.receive()).not.toBeNull();
  first.close();
  await new Promise((r) => setTimeout(r, 20)); // the closed connection's pre-auth slot is released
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
    await as(b, () => newCarrier({ net: deaf, now: () => NOW, limits: fast }).start(b.db));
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
    const ca = newCarrier({ net: slow, now: () => NOW, limits: { ...fast, challengeMs: 40 } });
    await as(a, () => ca.start(a.db));
    const r = await as(a, () => ca.syncNow());
    expect(r.peers).toBe(0);
    await settle(async () => closes.length > 0);
    await new Promise((res) => setTimeout(res, 20));
    expect(closes[0]).toHaveBeenCalled();
  });
});

describe('gate fix lane B', () => {
  const peers = (lan: FakeLan) => lan.services.filter((s) => s.name !== 'stranger');

  test('SEC4: two overlapping starts leave one listener and one advertisement', async () => {
    const { a } = await pair2();
    const lan = new FakeLan();
    const ca = mk(lan, a);
    await as(a, () => Promise.all([ca.start(a.db), ca.start(a.db)]));
    expect(lan.listeners.size).toBe(1);
    expect(lan.services.length).toBe(1);
    ca.stop();
    expect(lan.listeners.size).toBe(0);
    expect(lan.services.length).toBe(0);
  });

  test('SEC4: stop() then start() while the first start is in flight leaves exactly one', async () => {
    const { a } = await pair2();
    const lan = new FakeLan();
    const ca = mk(lan, a);
    const first = as(a, () => ca.start(a.db));
    ca.stop();
    const second = as(a, () => ca.start(a.db));
    await Promise.all([first, second]);
    expect(lan.listeners.size).toBe(1);
    expect(lan.services.length).toBe(1);
    ca.stop();
    expect(lan.listeners.size + lan.services.length).toBe(0);
  });

  test('SEC4: a stop() during start leaves nothing up', async () => {
    const { a } = await pair2();
    const lan = new FakeLan();
    const ca = mk(lan, a);
    const first = as(a, () => ca.start(a.db));
    ca.stop();
    await first;
    expect(lan.listeners.size + lan.services.length).toBe(0);
  });

  test('SEC5: the manifest does not ask for NEARBY_WIFI_DEVICES', () => {
    const app = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../../app.json'), 'utf8'));
    expect(app.expo.android.permissions).not.toContain('android.permission.NEARBY_WIFI_DEVICES');
    expect(app.expo.android.permissions).toEqual(expect.arrayContaining(['android.permission.INTERNET', 'android.permission.ACCESS_WIFI_STATE', 'android.permission.CHANGE_WIFI_MULTICAST_STATE']));
  });

  test('F9: patch-package is a build tool (devDependencies) and postinstall still runs it', () => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../../package.json'), 'utf8'));
    expect(pkg.dependencies['patch-package']).toBeUndefined();
    expect(pkg.devDependencies['patch-package']).toBeDefined();
    expect(pkg.scripts.postinstall).toBe('patch-package');
  });

  test('SEC6: the advertised tag is the day tag, so it differs from one day to the next', async () => {
    const { a } = await pair2();
    const lan = new FakeLan();
    const day = (iso: string) => newCarrier({ net: lan.net(a), now: () => new Date(iso), limits: fast });
    const c1 = day('2026-10-04T10:00:00Z');
    await as(a, () => c1.start(a.db));
    const t1 = lan.services[0].txt.h;
    c1.stop();
    await as(a, () => day('2026-10-05T10:00:00Z').start(a.db));
    expect(lan.services[0].txt.h).not.toBe(t1);
    expect(t1).toBe(await tagOf(a, '2026-10-04'));
    expect(lan.services[0].txt.h).toBe(await tagOf(a, '2026-10-05'));
  });

  test('SEC6: a phone left started across Amsterdam midnight re-advertises with the new day tag; stop() leaves no timer', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    try {
      const { a } = await pair2();
      const lan = new FakeLan();
      let clock = new Date('2026-10-04T21:30:00Z'); // 23:30 Amsterdam (CEST)
      const c = newCarrier({ net: lan.net(a), now: () => clock, limits: fast });
      await as(a, () => c.start(a.db));
      expect(lan.services.map((x) => x.txt.h)).toEqual([await tagOf(a, '2026-10-04')]);
      clock = new Date('2026-10-04T22:00:30Z'); // just after midnight
      await as(a, async () => { await jest.advanceTimersByTimeAsync(31 * 60_000); });
      expect(lan.services.map((x) => x.txt.h)).toEqual([await tagOf(a, '2026-10-05')]); // replaced, not added
      expect(lan.listeners.size).toBe(1);
      expect(jest.getTimerCount()).toBe(1); // re-armed for the next midnight
      c.stop();
      expect(jest.getTimerCount()).toBe(0);
      expect(lan.services).toEqual([]);
    } finally { jest.useRealTimers(); }
  });

  test('msToAmsterdamMidnight: CEST, CET and the clock-change nights', () => {
    const h = (iso: string) => msToAmsterdamMidnight(new Date(iso)) / 3_600_000;
    expect(h('2026-10-04T21:30:00Z')).toBeCloseTo(0.5, 2); // 23:30 CEST
    expect(h('2026-12-10T22:30:00Z')).toBeCloseTo(0.5, 2); // 23:30 CET
    expect(h('2026-10-24T21:00:00Z')).toBeCloseTo(1.0, 2); // 23:00 CEST the night before the change
    expect(h('2026-10-25T00:30:00Z')).toBeCloseTo(22.5, 2); // 02:30 CEST on the 25th; midnight of the 26th is CET (the day is 25 h long)
  });

  test('SEC6: the initiator accepts a peer whose tag is from yesterday, not from two days ago', async () => {
    const { a, b } = await pair2();
    const lan = new FakeLan();
    const at = (l: FakeLan, p: Phone, iso: string) => newCarrier({ net: l.net(p), now: () => new Date(iso), limits: fast });
    await as(b, () => at(lan, b, '2026-10-04T10:00:00Z').start(b.db));
    const ca = at(lan, a, '2026-10-05T10:00:00Z');
    await as(a, () => ca.start(a.db));
    expect((await as(a, () => ca.syncNow())).peers).toBe(1);
    const lan2 = new FakeLan();
    await as(b, () => at(lan2, b, '2026-10-04T10:00:00Z').start(b.db));
    const ca2 = at(lan2, a, '2026-10-06T10:00:00Z');
    await as(a, () => ca2.start(a.db));
    expect((await as(a, () => ca2.syncNow())).peers).toBe(0);
  });

  test('SEC6: a responder refuses a hello carrying a tag older than yesterday', async () => {
    const { a, lan } = await twoPhones();
    const svc = peers(lan)[0];
    const keyGen = (await householdOf(a)).keyGen;
    const c = lan.rawConnect(svc.host, svc.port);
    await c.send(hello(await tagOf(a, addDays(amsterdamDay(NOW), -2)), keyGen, newNonce()));
    expect(await c.receive()).toBeNull();
    const ok = lan.rawConnect(svc.host, svc.port);
    await ok.send(hello(await tagOf(a, addDays(amsterdamDay(NOW), -1)), keyGen, newNonce()));
    expect(await ok.receive()).not.toBeNull();
  });

  test('SEC7: a peer advertised at a public address is never connected to', async () => {
    const { a, lan, ca } = await twoPhones();
    const tag = await tagOf(a);
    const hits: string[] = [];
    for (const host of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '11.0.0.1', '100.64.0.1']) {
      lan.listeners.set(`${host}:5000`, () => { hits.push(host); });
      lan.services.push({ name: `x${host}`, host, port: 5000, txt: { h: tag } });
    }
    const r = await as(a, () => ca.syncNow());
    expect(hits).toEqual([]);
    expect(r.peers).toBe(1); // only the real phone on 10.0.0.x
  });

  test('SEC7: private and link-local addresses are candidates', async () => {
    const { a, lan, ca } = await twoPhones({ maxPeers: 10 });
    const tag = await tagOf(a);
    const hits: string[] = [];
    for (const host of ['192.168.1.9', '172.16.0.4', '172.31.9.9', '169.254.3.3']) {
      lan.listeners.set(`${host}:5000`, (c) => { hits.push(host); c.close(); });
      lan.services.push({ name: `x${host}`, host, port: 5000, txt: { h: tag } });
    }
    await as(a, () => ca.syncNow());
    expect(hits.sort()).toEqual(['169.254.3.3', '172.16.0.4', '172.31.9.9', '192.168.1.9']);
  });

  test('SEC8: one address holds one pre-auth slot; another address still gets in', async () => {
    const { lan } = await twoPhones({ maxConns: 3, challengeMs: 5000 });
    const svc = peers(lan)[0];
    const first = lan.rawConnect(svc.host, svc.port, '10.0.7.7'); // silent, holds the slot
    const second = lan.rawConnect(svc.host, svc.port, '10.0.7.7');
    expect(await second.receive()).toBeNull(); // refused: that address already has a pre-auth connection
    const other = lan.rawConnect(svc.host, svc.port, '10.0.7.8');
    await new Promise((r) => setTimeout(r, 20));
    expect(other.peer.closed).toBe(false);
    first.close(); other.close();
  });

  test('SEC8: the slot is free again once the address fails its challenge', async () => {
    const { lan } = await twoPhones({ maxConns: 3, challengeMs: 40 });
    const svc = peers(lan)[0];
    const first = lan.rawConnect(svc.host, svc.port, '10.0.7.7');
    expect(await first.receive()).toBeNull(); // challenge window closed it
    await new Promise((r) => setTimeout(r, 10));
    const again = lan.rawConnect(svc.host, svc.port, '10.0.7.7');
    await new Promise((r) => setTimeout(r, 10));
    expect(again.peer.closed).toBe(false);
  });
});

test('F9: a 1.5 MB frame arriving in 64-byte chunks is assembled in linear time', async () => {
  const h: Record<string, (...a: any[]) => void> = {};
  const c = socketConn({ on: (ev: string, fn: (...a: any[]) => void) => { h[ev] = fn; }, write: jest.fn(), destroy: jest.fn() });
  const body = new Uint8Array(1_500_000).fill(5);
  const wire = new Uint8Array(4 + body.length);
  new DataView(wire.buffer).setUint32(0, body.length);
  wire.set(body, 4);
  const got = c.receive(2 * 1024 * 1024);
  const t0 = Date.now();
  for (let i = 0; i < wire.length; i += 64) h.data(wire.subarray(i, i + 64));
  expect((await got)!.length).toBe(1_500_000);
  expect(Date.now() - t0).toBeLessThan(1500);
});

test('F9: a length prefix split across chunks, one byte at a time, still frames', async () => {
  const h: Record<string, (...a: any[]) => void> = {};
  const c = socketConn({ on: (ev: string, fn: (...a: any[]) => void) => { h[ev] = fn; }, write: jest.fn(), destroy: jest.fn() });
  const got = c.receive(10);
  for (const b of [0, 0, 0, 3, 7, 8, 9]) h.data(Uint8Array.of(b));
  expect(await got).toEqual(Uint8Array.of(7, 8, 9));
});
