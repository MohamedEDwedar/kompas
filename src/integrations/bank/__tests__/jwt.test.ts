import fs from 'node:fs';
import { createPublicKey, createVerify } from 'crypto';
import { b64url, mintJwt, rsaSha256Sign } from '../jwt';

// Throwaway test vectors (never real credentials): a PKCS#8 and a PKCS#1 2048-bit key.
const pem = fs.readFileSync('tests/fixtures/enablebanking/test-key.pem', 'utf8');
const pkcs1 = fs.readFileSync('tests/fixtures/enablebanking/test-key-pkcs1.pem', 'utf8');
const verify = (key: string, data: string, sig: Uint8Array) => { const v = createVerify('RSA-SHA256'); v.update(data); return v.verify(createPublicKey(key), Buffer.from(sig)); };

test('mints a verifiable RS256 JWT with the documented claims', () => {
  const now = new Date('2026-09-13T10:00:00Z');
  const jwt = mintJwt('app-123', pem, now);
  const [h, p, s] = jwt.split('.');
  expect(JSON.parse(Buffer.from(h, 'base64url').toString())).toEqual({ typ: 'JWT', alg: 'RS256', kid: 'app-123' });
  expect(JSON.parse(Buffer.from(p, 'base64url').toString())).toEqual({ iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat: 1789293600, exp: 1789297200 });
  expect(verify(pem, `${h}.${p}`, Buffer.from(s, 'base64url'))).toBe(true);
});

test('RSA-SHA256 signatures match Node for PKCS#8 and PKCS#1 keys, and are deterministic', () => {
  for (const key of [pem, pkcs1]) {
    const sig = rsaSha256Sign(key, 'hello kompas');
    expect(verify(key, 'hello kompas', sig)).toBe(true);
    expect(verify(key, 'hello kompaz', sig)).toBe(false);
    const { createSign } = require('crypto');
    expect(Buffer.from(sig).toString('hex')).toBe(createSign('RSA-SHA256').update('hello kompas').sign(key).toString('hex'));
  }
});

test('b64url has no padding or +/ characters', () => {
  expect(b64url('??>>')).toBe('Pz8-Pg');
  expect(b64url(new Uint8Array([251, 255]))).toBe('-_8');
});

test('a key that is not RSA PEM is refused', () => {
  expect(() => rsaSha256Sign('not a key', 'x')).toThrow('bad-key');
});
