import { amsterdamDay } from '@/lib/dates';
import { StoreAuthError, StoreHttpError } from '../storeAuth';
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
  const r = await f(`${JUMBO_API}/users/login`, { method: 'POST', headers: JUMBO_HEADERS, body: JSON.stringify({ username, password }) });
  if (!r.ok) throw new StoreHttpError('jumbo', r.status);
  const token = r.headers.get('x-jumbo-token');
  if (!token) throw new Error('jumbo: no token in the login reply');
  return token;
}

const auth = (token: string) => ({ headers: { ...JUMBO_HEADERS, 'x-jumbo-token': token } });
/** The order's day: its delivery (or pick-up) date, else when it was placed. */
export const orderDay = (o: JumboOrder) => amsterdamDay(new Date(o.delivery?.date ?? o.created ?? 0));
// Completed orders only: an open one can still change, a cancelled one was never paid.
const DONE = new Set(['PICKED_UP', 'DELIVERED', 'COMPLETED']);

/** The first page of orders (20), completed ones since `since`. ponytail: page when > 20 orders since the last sync. */
export async function listOrders(token: string, since: Date, f: typeof fetch = fetch): Promise<ReceiptSummary[]> {
  const body = await getJson<{ orders?: { data?: JumboOrder[] } }>(`${JUMBO_API}/users/me/orders?offset=0&count=${PAGE}`, auth(token), f);
  const from = amsterdamDay(since);
  return (body.orders?.data ?? [])
    .filter((o) => DONE.has(o.status) && orderDay(o) >= from)
    .map((o) => ({ externalId: String(o.id), purchasedAt: orderDay(o), totalCents: o.prices?.total?.amount ?? 0, store: 'online' }));
}

export async function getOrder(token: string, id: string, f: typeof fetch = fetch): Promise<JumboOrder> {
  const body = await getJson<{ order?: { data?: JumboOrder } }>(`${JUMBO_API}/users/me/orders/${encodeURIComponent(id)}`, auth(token), f);
  if (!body.order?.data) throw new Error('jumbo: no order in the reply');
  return body.order.data;
}
