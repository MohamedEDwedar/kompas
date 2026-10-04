import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, randomBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { compareHlc, decodeHlc } from '../../hlc';
import type { ChangeRecord } from '../../records';

export { macEqual } from '../../household';

/** What the advertisement carries: 8 hex characters of HMAC(household key, Amsterdam day), nothing else. It changes daily, so it is no stable identifier. */
export const dayTag = (key: Uint8Array, day: string): string => bytesToHex(hmac(sha256, key, utf8ToBytes(`kompas-wifi-tag|${day}`))).slice(0, 8);
export const newNonce = (): string => bytesToHex(randomBytes(16));

const HEX = (n: number) => new RegExp(`^[0-9a-f]{${n}}$`);
const parse = (b: Uint8Array): Record<string, unknown> | null => {
  try {
    const v = JSON.parse(new TextDecoder().decode(b));
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch { return null; }
};
const text = (o: object) => utf8ToBytes(JSON.stringify(o));

// Challenge, four short frames (every one under PRE_AUTH_MAX bytes):
//   initiator -> hello {h, g, n=na}        the public hash prefix, its key generation, a fresh nonce
//   responder -> challenge {n=nb}          only when h and g match its household (else it closes without a byte)
//   initiator -> proof {m = HMAC(K, 'init'|h|g|na|nb)}
//   responder -> proof {m = HMAC(K, 'resp'|h|g|na|nb)}   only when the initiator's proof checked
// K is the current-generation household key. A stranger never gets a MAC out of the responder, and the roles are in the MAC so one proof
// cannot be reflected back.
export const PRE_AUTH_MAX = 256;

export const hello = (h: string, g: number, n: string) => text({ h, g, n });
export const challenge = (n: string) => text({ n });
export const proofMsg = (m: string) => text({ m });
export const parseHello = (b: Uint8Array): { h: string; g: number; n: string } | null => {
  const v = parse(b);
  return v && typeof v.h === 'string' && HEX(8).test(v.h) && Number.isInteger(v.g) && (v.g as number) >= 1 && typeof v.n === 'string' && HEX(32).test(v.n) ? { h: v.h, g: v.g as number, n: v.n } : null;
};
export const parseChallenge = (b: Uint8Array): string | null => { const v = parse(b); return v && typeof v.n === 'string' && HEX(32).test(v.n) ? v.n : null; };
export const parseProof = (b: Uint8Array): string | null => { const v = parse(b); return v && typeof v.m === 'string' && HEX(64).test(v.m) ? v.m : null; };

export const proof = (role: 'init' | 'resp', key: Uint8Array, h: string, g: number, na: string, nb: string): string =>
  bytesToHex(hmac(sha256, key, utf8ToBytes(`kompas-wifi|${role}|${h}|${g}|${na}|${nb}`)));

// share_state travels sealed (member ids and clocks are not for the Wi-Fi's other guests), bound to this session by the two nonces.
const aad = (na: string, nb: string) => utf8ToBytes(`kompas-wifi-state|${na}|${nb}`);
export function sealState(state: Record<string, string>, key: Uint8Array, na: string, nb: string): Uint8Array {
  const nonce = randomBytes(24);
  const ct = xchacha20poly1305(key, nonce, aad(na, nb)).encrypt(text(state));
  const out = new Uint8Array(24 + ct.length);
  out.set(nonce); out.set(ct, 24);
  return out;
}
export function openState(bytes: Uint8Array, key: Uint8Array, na: string, nb: string): Record<string, string> | null {
  try {
    const v = parse(xchacha20poly1305(key, bytes.subarray(0, 24), aad(na, nb)).decrypt(bytes.subarray(24)));
    const entries = v ? Object.entries(v) : [];
    return entries.length <= 256 && entries.every(([, x]) => typeof x === 'string') ? (v as Record<string, string>) : null;
  } catch { return null; }
}

/** Frame types after the challenge: the first byte. */
export const FRAME = { state: 1, batch: 2, done: 3, ack: 4 } as const;
export const frame = (type: number, body: Uint8Array = new Uint8Array()): Uint8Array => {
  const out = new Uint8Array(1 + body.length);
  out[0] = type; out.set(body, 1);
  return out;
};

/** Records the peer lacks: those whose clock is above the peer's highest applied clock for their author (all of an author the peer has not seen). */
export function newerThan(records: ChangeRecord[], peerState: Record<string, string>): ChangeRecord[] {
  return records.filter((r) => {
    const s = peerState[r.author];
    return !s || compareHlc(r.hlc, decodeHlc(s)) > 0;
  });
}

/** Records in groups whose plain JSON size stays within `max` (a single larger record travels alone). */
export function splitBySize(records: ChangeRecord[], max: number): ChangeRecord[][] {
  const out: ChangeRecord[][] = [];
  let cur: ChangeRecord[] = [], bytes = 0;
  for (const r of records) {
    const n = JSON.stringify(r).length;
    if (cur.length && bytes + n > max) { out.push(cur); cur = []; bytes = 0; }
    cur.push(r); bytes += n;
  }
  if (cur.length) out.push(cur);
  return out;
}
