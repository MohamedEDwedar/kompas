import * as Crypto from 'expo-crypto';

// PKCE (RFC 7636, S256), shared by every OAuth flow that builds its own authorize request.
const b64url = (s: string) => s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const bytesToB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

export async function pkce(): Promise<{ verifier: string; challenge: string }> {
  const verifier = b64url(bytesToB64(Crypto.getRandomBytes(64))); // 86 characters of [A-Za-z0-9_-]
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, { encoding: Crypto.CryptoEncoding.BASE64 });
  return { verifier, challenge: b64url(digest) };
}
