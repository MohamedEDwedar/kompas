import { log } from '@/lib/log';

// The Enable Banking AIS API (build spec §5, phone spec §8.2): every call carries a freshly minted RS256 JWT.
// Shapes follow the documented responses (the recorded fixtures are hand-written from the docs until the
// owner records live ones — tests/fixtures/enablebanking/*.json "_source").
export interface EbAspsp { name: string; country: string; logo: string | null; psu_types: string[] }
export interface EbAccount { uid: string; iban: string | null; name: string | null; currency: string; cash_account_type: string | null; product: string | null }
export interface EbTransaction {
  entry_reference: string | null;
  transaction_amount: { amount: string; currency: string };
  credit_debit_indicator: 'CRDT' | 'DBIT';
  status: 'BOOK' | 'PDNG';
  booking_date: string | null;
  value_date: string | null;
  creditor?: { name?: string } | null;
  debtor?: { name?: string } | null;
  creditor_account?: { iban?: string } | null;
  debtor_account?: { iban?: string } | null;
  remittance_information?: string[] | null;
  bank_transaction_code?: { description?: string } | null;
}
export interface EbBalance { name: string; balance_amount: { amount: string; currency: string }; balance_type: string; reference_date?: string }

export class EbError extends Error {
  constructor(public status: number, public body: unknown) {
    super(`enablebanking ${status}`);
    this.name = 'EbError';
  }
}

export interface EbClient {
  application(): Promise<{ name: string; redirect_urls: string[] }>;
  aspsps(country: string, psuType: 'personal'): Promise<EbAspsp[]>;
  auth(i: { aspsp: { name: string; country: string }; redirectUrl: string; validUntil: string; state: string }): Promise<{ url: string; authorization_id: string }>;
  session(code: string): Promise<{ session_id: string; accounts: EbAccount[]; access: { valid_until: string } }>;
  deleteSession(sessionId: string): Promise<void>;
  transactions(accountUid: string, dateFrom: string, continuationKey?: string): Promise<{ transactions: EbTransaction[]; continuation_key: string | null }>;
  balances(accountUid: string): Promise<EbBalance[]>;
}

type RawAccount = { uid: string; account_id?: { iban?: string } | null; name?: string | null; currency: string; cash_account_type?: string | null; product?: string | null };

// A sync asks one account after the other, and Reconnect waits for its answer: a call that hangs must end. HTTP 408 by our own clock,
// so it is no "offline" (status 0): the bank may have been asked, and the call counts for its daily limit.
const REQUEST_TIMEOUT_MS = 30_000;
// The consent code works once and the bank is asked for the accounts meanwhile: ended too early, the owner has to give the consent again.
const SESSION_TIMEOUT_MS = 90_000;

export function makeEbClient(deps: { fetch: typeof fetch; token: () => Promise<string>; baseUrl?: string; timeoutMs?: number }): EbClient {
  const base = (deps.baseUrl ?? 'https://api.enablebanking.com').replace(/\/$/, '');
  async function req<T>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown, limitMs = REQUEST_TIMEOUT_MS): Promise<T> {
    const headers = { Authorization: `Bearer ${await deps.token()}`, Accept: 'application/json', 'Content-Type': 'application/json' };
    // Raced as well as aborted: a fetch that ignores the signal ends too. Headers and body share the one limit.
    const ctl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        log.warn('eb request timed out', { method, path: path.split('?')[0] });
        reject(new EbError(408, { message: 'timeout' }));
        ctl.abort();
      }, deps.timeoutMs ?? limitMs);
    });
    try {
      return await Promise.race([send<T>(method, path, headers, body, ctl.signal), late]);
    } finally {
      clearTimeout(timer);
    }
  }
  async function send<T>(method: string, path: string, headers: Record<string, string>, body: unknown, signal: AbortSignal): Promise<T> {
    let res: Response;
    try {
      res = await deps.fetch(`${base}${path}`, { method, headers, signal, ...(body !== undefined && { body: JSON.stringify(body) }) });
    } catch (e) {
      log.warn('eb request failed', { method, path: path.split('?')[0], error: String(e) });
      throw new EbError(0, { message: String(e) });
    }
    log.info('eb', { method, path: path.split('?')[0], status: res.status }); // never bodies: they hold account data
    const text = await res.text();
    const json = text ? JSON.parse(text) : null;
    if (!res.ok) throw new EbError(res.status, json);
    return json as T;
  }
  const q = (p: Record<string, string | undefined>) => Object.entries(p).filter(([, v]) => v != null).map(([k, v]) => `${k}=${encodeURIComponent(v!)}`).join('&');
  return {
    application: () => req('GET', '/application'),
    aspsps: async (country, psuType) => (await req<{ aspsps: (EbAspsp & Record<string, unknown>)[] }>('GET', `/aspsps?${q({ country, psu_type: psuType })}`)).aspsps.map((a) => ({ name: a.name, country: a.country, logo: a.logo ?? null, psu_types: a.psu_types ?? [] })),
    auth: (i) => req('POST', '/auth', { access: { valid_until: i.validUntil }, aspsp: i.aspsp, state: i.state, redirect_url: i.redirectUrl, psu_type: 'personal' }),
    session: async (code) => {
      const s = await req<{ session_id: string; accounts: RawAccount[]; access: { valid_until: string } }>('POST', '/sessions', { code }, SESSION_TIMEOUT_MS);
      return { ...s, accounts: s.accounts.map((a) => ({ uid: a.uid, iban: a.account_id?.iban ?? null, name: a.name ?? null, currency: a.currency, cash_account_type: a.cash_account_type ?? null, product: a.product ?? null })) };
    },
    deleteSession: async (sessionId) => { await req('DELETE', `/sessions/${encodeURIComponent(sessionId)}`); },
    transactions: async (uid, dateFrom, continuationKey) => {
      const r = await req<{ transactions: EbTransaction[]; continuation_key?: string | null }>('GET', `/accounts/${encodeURIComponent(uid)}/transactions?${q({ date_from: dateFrom, continuation_key: continuationKey })}`);
      return { transactions: r.transactions ?? [], continuation_key: r.continuation_key ?? null };
    },
    balances: async (uid) => (await req<{ balances: EbBalance[] }>('GET', `/accounts/${encodeURIComponent(uid)}/balances`)).balances ?? [],
  };
}
