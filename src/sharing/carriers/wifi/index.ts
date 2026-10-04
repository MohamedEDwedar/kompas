import type { Db } from '@/data/db';
import { shareState } from '@/data/schema';
import { addDays, amsterdamDay } from '@/lib/dateMath';
import { log } from '@/lib/log';
import config from '../../../../config/sharing.json';
import type { ShareArea } from '../../adapters';
import { encodeBatch } from '../../batch';
import { snapshotRecords } from '../../compact';
import { loadKeys } from '../../household';
import { applyBatchDetailed } from '../../incoming';
import { getHousehold, randomHex } from '../../repo';
import { withShareLock } from '../../sync';
import type { NearbyResult, PeerCarrier } from '../types';
import { isLanAddress, type Conn, type Net, type Peer } from './net';
import { challenge, dayTag, FRAME, frame, hello, macEqual, newerThan, newNonce, openState, parseChallenge, parseHello, parseProof, PRE_AUTH_MAX, proof, proofMsg, sealState, splitBySize } from './protocol';

const MAX_PLAIN = 16 * 1024 * 1024;
/** Caps that hold before the challenge completes (connections, time, bytes per frame: PRE_AUTH_MAX) and over a whole exchange. */
export interface Limits { maxConns: number; challengeMs: number; exchangeMs: number; frameMax: number; maxBytes: number; browseMs: number; maxPeers: number }
export const LIMITS: Limits = { maxConns: 3, challengeMs: 5_000, exchangeMs: 60_000, frameMax: 1024 * 1024, maxBytes: MAX_PLAIN, browseMs: 3_000, maxPeers: 4 };

const NONCES = 256; // the responder's memory of hello nonces: a replayed hello is refused

type Household = NonNullable<Awaited<ReturnType<typeof getHousehold>>>;
interface Session { db: Db; h: Household; key: Uint8Array; na: string; nb: string; now: () => Date; limits: Limits }

/** Both sides, after the challenge: swap share_state, send what the peer lacks, apply what comes. */
async function exchange(s: Session, c: Conn, out: Omit<NearbyResult, 'peers'>): Promise<void> {
  let bytes = 0;
  const rx = async () => {
    const m = await c.receive(s.limits.frameMax);
    bytes += m?.length ?? 0;
    return m && bytes <= s.limits.maxBytes ? m : null;
  };
  const mine: Record<string, string> = {};
  for (const r of await s.db.select().from(shareState)) mine[r.memberId] = r.hlc;
  await c.send(frame(FRAME.state, sealState(mine, s.key, s.na, s.nb)));
  const first = await rx();
  const theirs = first && first[0] === FRAME.state ? openState(first.subarray(1), s.key, s.na, s.nb) : null;
  if (!theirs) return log.warn('share: nearby peer sent no usable state');
  // read under the lock (a consistent snapshot), send outside it
  const records = newerThan(await withShareLock(() => snapshotRecords(s.db, s.h.myMemberId, s.h.keyGen)), theirs);
  let offered = 0;
  for (const group of splitBySize(records, config.limits.maxBatchBytes)) {
    await c.send(frame(FRAME.batch, encodeBatch(group, s.key, { householdId: s.h.id, keyGen: s.h.keyGen, batchId: randomHex(16) })));
    offered += group.length;
  }
  await c.send(frame(FRAME.done));
  const keys = await loadKeys(s.db);
  for (let m = await rx(); m && m[0] === FRAME.batch; m = await rx()) {
    const r = await withShareLock(() => applyBatchDetailed(s.db, m!.subarray(1), s.now(), keys));
    if (r.status === 'applied') { out.received += r.applied; for (const a of r.areas) out.areas.add(a); }
    else if (r.status === 'rejected' || r.status === 'future-key') out.rejected++;
  }
  // The peer has everything of mine only once it says so: "sent" counts what it applied, not what left this phone.
  await c.send(frame(FRAME.ack));
  const ack = await rx();
  if (ack?.[0] === FRAME.ack) out.sent += offered;
  else if (offered) log.warn('share: nearby peer did not confirm', { records: offered });
}

/** Closes `c` after `ms` (a pending receive then returns null); the returned function cancels it. */
const closeAfter = (c: Conn, ms: number): (() => void) => { const t = setTimeout(() => c.close(), ms); return () => clearTimeout(t); };

/**
 * Same-Wi-Fi peer exchange. `start` (foreground, with a household) advertises `_kompas._tcp` with a daily 8-character tag (HMAC of the
 * household key and the Amsterdam day, so it is no stable identifier) and listens; `syncNow` is the "sync now nearby" action: browse, and
 * exchange with every phone on a private address that advertises today's or yesterday's tag.
 * Every exchange opens with an HMAC challenge under the current-generation household key; nothing is sent before it completes
 * but a nonce, and its connections, time and frame sizes are capped. Never touches share_outbox (that belongs to the storage carrier).
 * `onApplied` hears the areas a received batch changed (the screens refresh them).
 */
export function createWifiCarrier(deps: { net: Net; now: () => Date; limits?: Partial<Limits>; onApplied?: (areas: Set<ShareArea>) => void }): PeerCarrier {
  const limits = { ...LIMITS, ...deps.limits };
  const me = randomHex(8); // this phone's instance name: browse skips it
  let db: Db | null = null;
  let up: { stop(): void }[] = [];
  let gen = 0; // bumped by every start and stop: a start that finds it changed abandons what it opened
  let midnight: ReturnType<typeof setTimeout> | null = null; // re-advertises when the Amsterdam day (so the tag) changes
  const preAuth = new Set<string>(); // addresses with a connection that has not passed its challenge: one each
  const tags = (key: Uint8Array): string[] => { const day = amsterdamDay(deps.now()); return [dayTag(key, day), dayTag(key, addDays(day, -1))]; };
  const conns = new Set<Conn>();
  const seen: string[] = [];
  const empty = (): NearbyResult => ({ peers: 0, sent: 0, received: 0, rejected: 0, areas: new Set() });
  const refuse = (reason: string) => log.warn('share: nearby peer refused', { reason }); // the reason only, never contents

  const ready = async (d: Db) => {
    const h = await getHousehold(d);
    const key = h ? (await loadKeys(d)).get(h.keyGen) : undefined;
    return h && key ? { h, key } : null;
  };

  /** Runs `fn` on a tracked connection that is closed after the exchange time cap; a failure is logged by name only. */
  async function guarded(c: Conn, fn: () => Promise<void>): Promise<void> {
    conns.add(c);
    const cancel = closeAfter(c, limits.exchangeMs);
    try { await fn(); }
    catch (e) { log.warn('share: nearby exchange failed', { error: e instanceof Error ? e.name : 'error' }); }
    finally { cancel(); conns.delete(c); c.close(); }
  }

  async function answer(d: Db, c: Conn): Promise<void> {
    const out = empty();
    const stop = closeAfter(c, limits.challengeMs);
    let s: Session;
    try {
      const raw = await c.receive(PRE_AUTH_MAX);
      const hi = raw && parseHello(raw);
      const r = hi ? await ready(d) : null;
      if (!hi || !r) return; // not a hello, or no household here: nothing is said
      if (!tags(r.key).includes(hi.h)) return refuse('household');
      if (hi.g !== r.h.keyGen) return refuse('generation');
      if (seen.includes(hi.n)) return refuse('replay');
      seen.push(hi.n);
      if (seen.length > NONCES) seen.shift();
      const nb = newNonce();
      await c.send(challenge(nb));
      const m = parseProof((await c.receive(PRE_AUTH_MAX)) ?? new Uint8Array());
      if (!m || !macEqual(m, proof('init', r.key, hi.h, hi.g, hi.n, nb))) return refuse('proof');
      await c.send(proofMsg(proof('resp', r.key, hi.h, hi.g, hi.n, nb)));
      s = { db: d, h: r.h, key: r.key, na: hi.n, nb, now: deps.now, limits };
    } finally { stop(); if (c.remote) preAuth.delete(c.remote); }
    await exchange(s, c, out);
    if (out.areas.size) deps.onApplied?.(out.areas);
  }

  async function initiate(d: Db, c: Conn, tag: string, out: NearbyResult): Promise<void> {
    const r = await ready(d);
    if (!r) return;
    const h = tag, g = r.h.keyGen, na = newNonce();
    const stop = closeAfter(c, limits.challengeMs);
    let nb: string | null;
    try {
      await c.send(hello(h, g, na));
      nb = parseChallenge((await c.receive(PRE_AUTH_MAX)) ?? new Uint8Array());
      if (!nb) return refuse('no challenge');
      await c.send(proofMsg(proof('init', r.key, h, g, na, nb)));
      const m = parseProof((await c.receive(PRE_AUTH_MAX)) ?? new Uint8Array());
      if (!m || !macEqual(m, proof('resp', r.key, h, g, na, nb))) return refuse('proof');
    } finally { stop(); }
    await exchange({ db: d, h: r.h, key: r.key, na, nb, now: deps.now, limits }, c, out);
  }

  return {
    id: 'wifi',
    async start(d) {
      if (up.length) return;
      const mine = ++gen;
      db = d;
      const r = await ready(d);
      if (!r || gen !== mine) return; // no household: nothing is advertised; stopped or restarted while starting
      const l = await deps.net.listen((c) => {
        if (conns.size >= limits.maxConns || (c.remote && preAuth.has(c.remote))) return c.close();
        if (c.remote) preAuth.add(c.remote);
        void guarded(c, () => answer(d, c));
      });
      if (gen !== mine || up.length) return l.stop();
      const advertise = (key: Uint8Array) => deps.net.advertise({ type: '_kompas._tcp', name: me, port: l.port, txt: { h: tags(key)[0] } });
      up = [l, advertise(r.key)];
      const rearm = () => {
        midnight = setTimeout(async () => {
          const again = gen === mine ? await ready(d).catch(() => null) : null;
          if (!again || gen !== mine) return;
          up[1]?.stop();
          up = [up[0], advertise(again.key)];
          rearm();
        }, msToAmsterdamMidnight(deps.now()));
      };
      rearm();
    },
    stop() {
      gen++;
      if (midnight) clearTimeout(midnight);
      midnight = null;
      db = null;
      for (const u of up) u.stop();
      up = [];
      for (const c of [...conns]) c.close();
    },
    async syncNow() {
      const out = empty();
      const d = db;
      const r = d ? await ready(d) : null;
      if (!d || !r) return out;
      const want = tags(r.key);
      const found = new Map<string, Peer>();
      const b = deps.net.browse((p) => { if (p.id !== me && p.txt.h && want.includes(p.txt.h) && isLanAddress(p.host)) found.set(`${p.host}:${p.port}`, p); });
      await new Promise((res) => setTimeout(res, limits.browseMs));
      b.stop();
      for (const p of [...found.values()].slice(0, limits.maxPeers)) {
        const connecting = deps.net.connect(p.host, p.port);
        const c = await withTimeout(connecting, limits.challengeMs).catch(() => {
          connecting.then((late) => late.close(), () => undefined); // a socket that opens after we gave up is closed, not left dangling
          return null;
        });
        if (!c) continue;
        out.peers++;
        await guarded(c, () => initiate(d, c, p.txt.h!, out));
      }
      if (out.areas.size) deps.onApplied?.(out.areas);
      return out;
    },
  };
}

const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T> =>
  new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('timeout')), ms); p.then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); rej(e); }); });

/** Milliseconds from `now` to the next Amsterdam midnight (the tag changes then); +1 s so the day has turned when the timer fires. */
export function msToAmsterdamMidnight(now: Date): number {
  const day = amsterdamDay(now), next = addDays(day, 1);
  const [y, m, d] = next.split('-').map(Number);
  for (const offsetH of [1, 2]) { // CET, CEST
    const t = Date.UTC(y, m - 1, d) - offsetH * 3_600_000;
    if (amsterdamDay(new Date(t)) === next && amsterdamDay(new Date(t - 1)) === day) return t - now.getTime() + 1000;
  }
  return 3_600_000; // unreachable for real zones; re-check within the hour
}
