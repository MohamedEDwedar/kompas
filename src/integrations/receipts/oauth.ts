import * as Crypto from 'expo-crypto';

// Phase 7 (phone spec §9.2, §9.3): the login helpers both store sources share — PKCE (RFC 7636, S256), the
// authorize URL and reading the code out of the app redirect the WebView intercepts.
const b64url = (s: string) => s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const bytesToB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

export async function pkce(): Promise<{ verifier: string; challenge: string }> {
  const verifier = b64url(bytesToB64(Crypto.getRandomBytes(64))); // 86 characters of [A-Za-z0-9_-]
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, { encoding: Crypto.CryptoEncoding.BASE64 });
  return { verifier, challenge: b64url(digest) };
}

export function buildAuthUrl(base: string, params: Record<string, string>): string {
  return `${base}?${Object.entries(params).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')}`;
}

/** null when `url` is not the redirect; otherwise its code/state/error, when present. */
export function parseRedirect(url: string, redirectPrefix: string): { code?: string; state?: string; error?: string } | null {
  if (!url.startsWith(redirectPrefix)) return null;
  const q = url.includes('?') ? url.slice(url.indexOf('?') + 1).split('#')[0] : '';
  const out: { code?: string; state?: string; error?: string } = {};
  for (const pair of q.split('&')) {
    const [k, v] = pair.split('=');
    if ((k === 'code' || k === 'state' || k === 'error') && v) out[k] = decodeURIComponent(v);
  }
  return out;
}
