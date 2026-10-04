import { amsterdamDay } from '@/lib/dates';
import { StoreAuthError, StoreHttpError, StoreLoginError } from '../storeAuth';
import type { ReceiptSummary } from '../source';

// Phase 9 (phone spec §9.4): Jumbo's app API, mirrored from python-jumbo-api 0.9.0 and jumbo-wrapper 2.1.0 (MIT).
// The login posts the owner's e-mail and password once and keeps the x-jumbo-token the reply carries; there is no
// refresh token, so a refused token means logging in again. Only online orders exist here (in-store: photo).
export const JUMBO_API = 'https://mobileapi.jumbo.com/v17';
export const JUMBO_HEADERS = { 'Content-Type': 'application/json', 'x-jumbo-store': 'national', 'User-Agent': 'Jumbo/9.4.0 (Android)' };
const PAGE = 20;

interface Price { amount: number; currency?: string }
export interface JumboOrder {
  id: string;
  status: string;
  type?: string;
  created?: number;
  delivery?: { date?: number; time?: string; price?: Price };
  prices?: { total?: Price; itemTotal?: Price; totalDiscounts?: Price };
  orderProducts?: { product: { title: string; prices?: { price?: Price; unitPrice?: { price?: Price; unit?: string } } }; quantity: { amount: number; unit?: string } }[];
}

async function getJson<T>(url: string, init: RequestInit, f: typeof fetch): Promise<T> {
  const r = await f(url, init);
  if (r.status === 401 || r.status === 403) throw new StoreAuthError('jumbo');
  if (!r.ok) throw new StoreHttpError('jumbo', r.status);
  return (await r.json()) as T;
}

export async function jumboLogin(username: string, password: string, f: typeof fetch = fetch): Promise<string> {
  let r: Response;
  try {
    r = await f(`${JUMBO_API}/users/login`, { method: 'POST', headers: JUMBO_HEADERS, body: JSON.stringify({ username, password }) });
  } catch (e) {
    throw new StoreLoginError('jumbo', 'network', String(e).slice(0, 80));
  }
  // The status and the header names only (never a value): what the next "wrong password" report needs.
  const headerNames = () => [...r.headers.keys()].join(',');
  if (r.status === 401) throw new StoreLoginError('jumbo', 'credentials', 'HTTP 401');
  // 403 is Akamai's firewall refusing the request before any password is checked.
  if (!r.ok) throw new StoreLoginError('jumbo', 'changed', `HTTP ${r.status} [${headerNames()}]`);
  const token = r.headers.get('x-jumbo-token');
  if (!token) throw new StoreLoginError('jumbo', 'changed', `no x-jumbo-token [${headerNames()}]`);
  return token;
}

const auth = (token: string) => ({ headers: { ...JUMBO_HEADERS, 'x-jumbo-token': token } });
/** The order's day: its delivery (or pick-up) date, else when it was placed. */
export const orderDay = (o: JumboOrder) => amsterdamDay(new Date(o.delivery?.date ?? o.created ?? 0));
// Completed orders only: an open one can still change, a cancelled one was never paid.
const DONE = new Set(['PICKED_UP', 'DELIVERED', 'COMPLETED']);

const MAX_PAGES = 10;

/**
 * Completed orders since `since`, newest first: pages of 20 until a page reaches an order older than `since`, or
 * runs out (a short page), at most 10 pages.
 */
export async function listOrders(token: string, since: Date, f: typeof fetch = fetch): Promise<ReceiptSummary[]> {
  const from = amsterdamDay(since);
  const out: ReceiptSummary[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const body = await getJson<{ orders?: { data?: JumboOrder[] } }>(`${JUMBO_API}/users/me/orders?offset=${page * PAGE}&count=${PAGE}`, auth(token), f);
    const orders = body.orders?.data ?? [];
    for (const o of orders) if (DONE.has(o.status) && orderDay(o) >= from) out.push({ externalId: String(o.id), purchasedAt: orderDay(o), totalCents: o.prices?.total?.amount ?? 0, store: 'online' });
    if (orders.length < PAGE || orders.some((o) => orderDay(o) < from)) break;
  }
  return out;
}

export async function getOrder(token: string, id: string, f: typeof fetch = fetch): Promise<JumboOrder> {
  const body = await getJson<{ order?: { data?: JumboOrder } }>(`${JUMBO_API}/users/me/orders/${encodeURIComponent(id)}`, auth(token), f);
  if (!body.order?.data) throw new Error('jumbo: no order in the reply');
  return body.order.data;
}
