import { codeForm, postForm, refreshForm } from '@/integrations/oauth/tokenForm';
import { parseAmount } from '@/lib/parseAmount';
import { StoreAuthError, StoreHttpError, asLoginError, type Tokens } from '../../storeAuth';

// Lidl Plus app API — only token refresh, the receipt list and a receipt's detail. Mirrors
// https://github.com/Andre0512/lidl-plus lidlplus/api.py (main, read 27 Sep 2026) and ilidl 0.2.0
// (https://github.com/RoryDotGG/iLidl, MIT) client.py/auth.py: the same hosts, client id, scope, redirect and
// headers, which the Lidl Plus app itself sends. Unofficial (phone spec §16.6): one retry at most, never a loop.
export interface LidlConfig { country: 'NL'; language: 'nl'; appVersion: string; clientId: string; redirectUri: string; scope: string; authBase: string; ticketsBase: string }
// ilidl's DEFAULT_APP_VERSION; settings['lidl.appVersion'] overrides it when Lidl starts refusing old apps.
export const LIDL_APP_VERSION = '16.45.5';

export function lidlConfig(o: { appVersion?: string | null } = {}): LidlConfig {
  return {
    country: 'NL', language: 'nl', appVersion: o.appVersion || LIDL_APP_VERSION, clientId: 'LidlPlusNativeClient', redirectUri: 'com.lidlplus.app://callback',
    scope: 'openid profile offline_access lpprofile lpapis', authBase: 'https://accounts.lidl.com', ticketsBase: 'https://tickets.lidlplus.com/api',
  };
}

/** Cents from the API's numbers and the receipt's printed amounts ("12,34", "12.34", "1.234,50", "1.299", 14.93), read in the Dutch notation; an empty text is 0.
 * NaN when the text is no amount, or in doubt: "0.999" does not group thousands (src/engine/offers.ts has the same guard). */
export function parseEuro(v: string | number): number {
  if (typeof v === 'number') return Math.round(v * 100);
  const s = v.trim();
  if (!s) return 0;
  return /^\D*0[.,]\d{3}$/.test(s) ? NaN : parseAmount(s, 'nl') ?? NaN;
}

async function tokenCall(cfg: LidlConfig, form: Record<string, string>, f: typeof fetch): Promise<Tokens> {
  const r = await postForm(`${cfg.authBase}/connect/token`, form, { Authorization: `Basic ${btoa(`${cfg.clientId}:secret`)}` }, f);
  if (r.status === 401) throw new StoreAuthError('lidl');
  if (!r.ok) throw new StoreHttpError('lidl', r.status);
  const j = (await r.json()) as { access_token: string; refresh_token?: string; expires_in: number };
  return { accessToken: j.access_token, refreshToken: j.refresh_token ?? form.refresh_token ?? '', expiresIn: j.expires_in };
}
export const exchangeCode = (cfg: LidlConfig, code: string, verifier: string, f: typeof fetch = fetch) =>
  asLoginError('lidl', () => tokenCall(cfg, codeForm({ code, redirectUri: cfg.redirectUri, verifier }), f));
export const refreshTokens = (cfg: LidlConfig, refreshToken: string, f: typeof fetch = fetch) =>
  tokenCall(cfg, refreshForm({ refreshToken }), f);

export async function lidlGet<T>(cfg: LidlConfig, token: string, url: string, f: typeof fetch, extra: Record<string, string> = {}): Promise<T> {
  const r = await f(url, { headers: { Authorization: `Bearer ${token}`, 'App-Version': cfg.appVersion, 'Operating-System': 'iOs', App: 'com.lidl.eci.lidl.plus', 'Accept-Language': cfg.language, ...extra } });
  if (r.status === 401) throw new StoreAuthError('lidl');
  if (!r.ok) throw new StoreHttpError('lidl', r.status);
  return (await r.json()) as T;
}

export interface LidlTicketSummary { id: string; date: string; totalAmount: number | string; storeCode?: string }
export interface LidlTicket { id: string; date: string; totalAmount: number | string; store?: { name?: string; locality?: string } | null; htmlPrintedReceipt?: string }

const MAX_PAGES = 50;
/** Newest first; walks the pages until one ends before `since`, the list ends, a page adds no new ticket, or MAX_PAGES (review S13). */
export async function listTickets(cfg: LidlConfig, token: string, since: Date, f: typeof fetch = fetch): Promise<LidlTicketSummary[]> {
  const out: LidlTicketSummary[] = [];
  const seen = new Set<string>();
  for (let page = 1; ; page++) {
    const p = await lidlGet<{ size: number; totalCount: number; tickets: LidlTicketSummary[] }>(cfg, token, `${cfg.ticketsBase}/v2/${cfg.country}/tickets?pageNumber=${page}&onlyFavorite=false`, f);
    const fresh = p.tickets.filter((t) => new Date(t.date) >= since);
    const added = fresh.filter((t) => !seen.has(t.id));
    added.forEach((t) => seen.add(t.id));
    out.push(...added);
    // `size` may be missing (NaN) and a server may ignore pageNumber: a page with nothing new, or the cap, ends the walk.
    if (!added.length || fresh.length < p.tickets.length || page >= MAX_PAGES || page * p.size >= p.totalCount) return out;
  }
}
export const getTicket = (cfg: LidlConfig, token: string, id: string, f: typeof fetch = fetch) =>
  lidlGet<LidlTicket>(cfg, token, `${cfg.ticketsBase}/v3/${cfg.country}/tickets/${encodeURIComponent(id)}`, f);
