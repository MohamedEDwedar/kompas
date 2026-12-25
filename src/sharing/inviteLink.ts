// The invite as a link, which the QR on the inviter's phone holds: the pairing payload of household.ts inviteCode and nothing more, so it lives as
// long and works once, as that does. Any web page can open a `kompas://` address: whatever does not look exactly like an invite is refused here, and
// the caller asks the owner before it joins. An invite is a key to the household for ten minutes: never log one.
const LINK = 'kompas://join?p=';
const MAX = 2048;

const b64url = (s: string): string => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s: string): string => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));
const bytesIn = (v: unknown): number => { try { return typeof v === 'string' ? atob(v).length : 0; } catch { return 0; } };

/** The four fields of an invite and no other, as inviteCode writes them; null when `json` is none. Whether it is still valid is joinFromQr's to say. */
function payloadIn(json: string): string | null {
  try {
    const { householdId, inviterPublicKey, nonce, expiresAt } = (JSON.parse(json) ?? {}) as Record<string, unknown>;
    const ok = typeof householdId === 'string' && /^[0-9a-f]{32}$/.test(householdId) && bytesIn(inviterPublicKey) === 32 && bytesIn(nonce) === 16
      && typeof expiresAt === 'string' && !Number.isNaN(Date.parse(expiresAt));
    return ok ? JSON.stringify({ householdId, inviterPublicKey, nonce, expiresAt }) : null;
  } catch { return null; }
}

export const inviteLink = (qrPayload: string): string => LINK + b64url(qrPayload);

/** The payload an invite link carries, or null when it is not exactly such a link. */
export function parseInviteLink(url: string): string | null {
  if (!url.startsWith(LINK) || url.length > LINK.length + MAX) return null;
  const p = url.slice(LINK.length);
  if (!/^[A-Za-z0-9_-]+$/.test(p)) return null;
  try { return payloadIn(unb64url(p)); } catch { return null; }
}

/** What a scanner read: the link, or the bare payload that a phone on an older version shows. */
export const inviteFrom = (text: string): string | null => parseInviteLink(text) ?? (text.length <= MAX ? payloadIn(text) : null);
