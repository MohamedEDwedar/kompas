import { sha256 } from '@noble/hashes/sha2.js';

// Enable Banking authenticates every API call with an RS256 JWT minted on the phone from the owner's
// application key (build spec §16.3). Pure JS like the rest of our crypto: RSASSA-PKCS1-v1_5 over SHA-256
// with the key's CRT parameters and BigInt (tests check every signature against Node's crypto).

const enc = new TextEncoder();
const bytes = (i: Uint8Array | string) => (typeof i === 'string' ? enc.encode(i) : i);

export function b64url(input: Uint8Array | string): string {
  const b = bytes(input);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// ---- A minimal DER reader: enough for PKCS#1 RSAPrivateKey and PKCS#8 PrivateKeyInfo. ----
interface Tlv { tag: number; start: number; end: number }
function tlv(der: Uint8Array, at: number): Tlv {
  const tag = der[at];
  let len = der[at + 1];
  let start = at + 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + der[start + i];
    start += n;
  }
  if (start + len > der.length) throw new Error('bad-key');
  return { tag, start, end: start + len };
}
function children(der: Uint8Array, t: Tlv): Tlv[] {
  const out: Tlv[] = [];
  for (let at = t.start; at < t.end; ) {
    const c = tlv(der, at);
    out.push(c);
    at = c.end;
  }
  return out;
}
function bigint(der: Uint8Array, t: Tlv): bigint {
  let v = 0n;
  for (let i = t.start; i < t.end; i++) v = (v << 8n) | BigInt(der[i]);
  return v;
}

interface RsaKey { n: bigint; p: bigint; q: bigint; dp: bigint; dq: bigint; qinv: bigint; size: number }
function parseKey(pem: string): RsaKey {
  const m = /-----BEGIN (RSA )?PRIVATE KEY-----([\s\S]+?)-----END (RSA )?PRIVATE KEY-----/.exec(pem);
  if (!m) throw new Error('bad-key');
  let der: Uint8Array = Uint8Array.from(atob(m[2].replace(/\s+/g, '')), (c) => c.charCodeAt(0));
  let seq = tlv(der, 0);
  if (!m[1]) {
    // PKCS#8: SEQUENCE { version, algorithm, OCTET STRING { RSAPrivateKey } }
    const oct = children(der, seq)[2];
    if (!oct || oct.tag !== 0x04) throw new Error('bad-key');
    der = der.subarray(oct.start, oct.end);
    seq = tlv(der, 0);
  }
  const f = children(der, seq); // version, n, e, d, p, q, dp, dq, qinv
  if (f.length < 9) throw new Error('bad-key');
  const [n, , , p, q, dp, dq, qinv] = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => bigint(der, f[i]));
  return { n, p, q, dp, dq, qinv, size: Math.ceil(n.toString(16).length / 2) };
}

function modPow(base: bigint, exp: bigint, mod: bigint): bigint {
  let r = 1n;
  let b = base % mod;
  for (let e = exp; e > 0n; e >>= 1n) {
    if (e & 1n) r = (r * b) % mod;
    b = (b * b) % mod;
  }
  return r;
}

// DER DigestInfo prefix for SHA-256 (RFC 8017 §9.2 note 1).
const SHA256_PREFIX = [0x30, 0x31, 0x30, 0x0d, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x01, 0x05, 0x00, 0x04, 0x20];

/** RSASSA-PKCS1-v1_5 with SHA-256 ("RSA-SHA256"). */
export function rsaSha256Sign(privateKeyPem: string, data: string): Uint8Array {
  const k = parseKey(privateKeyPem);
  const t = [...SHA256_PREFIX, ...sha256(enc.encode(data))];
  const em = new Uint8Array(k.size);
  em[1] = 0x01;
  em.fill(0xff, 2, k.size - t.length - 1);
  em.set(t, k.size - t.length);
  let m = 0n;
  for (const b of em) m = (m << 8n) | BigInt(b);
  // CRT: two half-size exponentiations instead of one full one.
  const m1 = modPow(m, k.dp, k.p);
  const m2 = modPow(m, k.dq, k.q);
  const h = (k.qinv * (((m1 - m2) % k.p) + k.p)) % k.p;
  let s = m2 + h * k.q;
  const out = new Uint8Array(k.size);
  for (let i = k.size - 1; i >= 0; i--, s >>= 8n) out[i] = Number(s & 0xffn);
  return out;
}

export function mintJwt(applicationId: string, privateKeyPem: string, now: Date, ttlSeconds = 3600): string {
  const iat = Math.floor(now.getTime() / 1000);
  const header = b64url(JSON.stringify({ typ: 'JWT', alg: 'RS256', kid: applicationId }));
  const payload = b64url(JSON.stringify({ iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat, exp: iat + ttlSeconds }));
  return `${header}.${payload}.${b64url(rsaSha256Sign(privateKeyPem, `${header}.${payload}`))}`;
}
