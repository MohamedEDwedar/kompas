import { log } from '@/lib/log';
import { StoreAuthError, StoreHttpError, asLoginError, type Tokens } from '../../storeAuth';

// Albert Heijn app API — only the token calls and the two receipt queries. Mirrors python-appie 0.2.2
// (https://github.com/tijnschouten/appie, MIT) auth.py, client.py and receipts.py: the same hosts, client id,
// headers and GraphQL queries the AH app sends. Unofficial (phone spec §16.6): one retry at most, never a loop.
const API = 'https://api.ah.nl';
export const AH_CLIENT_ID = 'appie-ios';
export const AH_REDIRECT = 'appie://login-exit';
export const AH_LOGIN_URL = 'https://login.ah.nl/login';
export const AH_HEADERS = {
  'User-Agent': 'Appie/9.28 (iPhone17,3; iPhone; CPU OS 26_1 like Mac OS X)',
  'x-client-name': AH_CLIENT_ID,
  'x-client-version': '9.28',
  'x-application': 'AHWEBSHOP',
  Accept: 'application/json',
  'Content-Type': 'application/json',
};

async function post<T>(url: string, body: unknown, f: typeof fetch, token?: string): Promise<T> {
  const r = await f(url, { method: 'POST', headers: { ...AH_HEADERS, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  if (r.status === 401) throw new StoreAuthError('ah');
  if (!r.ok) throw new StoreHttpError('ah', r.status);
  return (await r.json()) as T;
}

type TokenReply = { access_token: string; refresh_token: string; expires_in: number };
const tokens = (j: TokenReply): Tokens => ({ accessToken: j.access_token, refreshToken: j.refresh_token, expiresIn: j.expires_in });
export const exchangeCode = (code: string, f: typeof fetch = fetch) => asLoginError('ah', async () => tokens(await post<TokenReply>(`${API}/mobile-auth/v1/auth/token`, { clientId: AH_CLIENT_ID, code }, f)));
export const refreshTokens = async (refreshToken: string, f: typeof fetch = fetch) => tokens(await post<TokenReply>(`${API}/mobile-auth/v1/auth/token/refresh`, { clientId: AH_CLIENT_ID, refreshToken }, f));

async function graphql<T>(token: string, query: string, variables: Record<string, unknown>, f: typeof fetch): Promise<T> {
  const j = await post<{ data?: T; errors?: { message?: string }[] }>(`${API}/graphql`, { query, variables }, f, token);
  if (j.errors?.length || !j.data) throw new Error(`ah graphql: ${j.errors?.[0]?.message ?? 'no data'}`);
  return j.data;
}

const LIST = `query FetchPosReceipts($offset: Int!, $limit: Int!) {
  posReceiptsPage(pagination: {offset: $offset, limit: $limit}) { posReceipts { id dateTime totalAmount { amount } } }
}`;
const DETAIL = `query FetchReceipt($id: String!) {
  posReceiptDetails(id: $id) {
    id memberId
    products { id quantity name price { amount } amount { amount } deposit { amount } weight { amount unit } }
    discounts { name amount { amount } }
    discountPersonal { description amount { amount } }
    stamps { quantity amount { amount } }
    total { amount }
    address { city }
  }
}`;
// The previous shape: if AH refuses any extra field of DETAIL, the receipt still imports with its products.
const DETAIL_BASIC = `query FetchReceipt($id: String!) { posReceiptDetails(id: $id) { id memberId products { id quantity name price { amount } amount { amount } } } }`;
export interface AhReceiptSummary { id: string; dateTime: string; totalAmount: { amount: number } }
export type AhMoney = { amount: number | null } | null;
// Every field past id/name/amount is optional: the live shape is unverified, so the parser tolerates absence.
export interface AhProduct { id: number; quantity: number; name: string; price?: AhMoney; amount: { amount: number }; deposit?: AhMoney; weight?: { amount: number | null; unit?: string | null } | null }
interface AhStamps { quantity?: number | null; amount?: AhMoney }
export interface AhReceiptDetail {
  id: string; products: AhProduct[];
  discounts?: { name?: string | null; amount?: AhMoney } | { name?: string | null; amount?: AhMoney }[] | null;
  discountPersonal?: { description?: string | null; amount?: AhMoney } | { description?: string | null; amount?: AhMoney }[] | null;
  stamps?: AhStamps | AhStamps[] | null;
  total?: AhMoney; address?: { city?: string | null } | null;
}

/** Newest first, by offset pages, until a page reaches a receipt before `since` or runs out. */
export async function listPosReceipts(token: string, since: Date, f: typeof fetch = fetch, limit = 50): Promise<AhReceiptSummary[]> {
  const out: AhReceiptSummary[] = [];
  for (let offset = 0; ; offset += limit) {
    const page = (await graphql<{ posReceiptsPage: { posReceipts: AhReceiptSummary[] } | null }>(token, LIST, { offset, limit }, f)).posReceiptsPage?.posReceipts ?? [];
    const fresh = page.filter((r) => new Date(r.dateTime) >= since);
    out.push(...fresh);
    if (fresh.length < page.length || page.length < limit) return out;
  }
}
export async function getPosReceipt(token: string, id: string, f: typeof fetch = fetch): Promise<AhReceiptDetail> {
  const get = (q: string) => graphql<{ posReceiptDetails: AhReceiptDetail }>(token, q, { id }, f).then((d) => d.posReceiptDetails);
  try { return await get(DETAIL); } catch (e) {
    // Only a GraphQL refusal falls back; 401/403 (StoreAuthError/StoreHttpError) and network errors rethrow.
    const msg = e instanceof Error ? e.message : '';
    if (!msg.startsWith('ah graphql:')) throw e;
    log.warn('ah.detail fallback', { msg: msg.slice(0, 120) });
    return get(DETAIL_BASIC);
  }
}
