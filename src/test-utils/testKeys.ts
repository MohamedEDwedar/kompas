import { generateKeyPairSync } from 'node:crypto';

// Throwaway RSA 2048 key made per test run, never stored: `*.pem` stays git-ignored so no private key ever
// lands in the repository. The same key in PKCS#8 (what Enable Banking hands out) and PKCS#1.
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
export const testKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
export const testKeyPkcs1Pem = privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();
