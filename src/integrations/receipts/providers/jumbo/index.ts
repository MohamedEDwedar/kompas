import type { Db } from '@/data/db';
import { getDb } from '@/data/db';
import { getSourceRow, upsertSourceRow } from '@/data/repos/receiptSources';
import { deleteSecret, getSecret, setSecret } from '@/integrations/secrets/secureStore';
import { amsterdamDay } from '@/lib/dates';
import { log } from '@/lib/log';
import cfg from '../../../../../config/jumbo.json';
import { NotLoggedIn, type NormalisedReceipt, type ReceiptSource, type ReceiptSummary, type SourceDescriptor } from '../../source';
import { StoreHttpError, StoreLoginError, type SecretStore } from '../../storeAuth';
import { jumboBridge } from './bridge';
import { JumboHost } from './Host';
import { parseJumboTill, tillLines } from './till';

// Jumbo through jumbo.com (spec 2026-10-04 §3.3): the site's own GraphQL, run inside a hidden WebView that shares the
// signed-in browser session (bridge.ts). Kompas keeps only a marker that the owner signed in; no token, never a
// password. Bodies, cookies and header values are never logged.
export interface JumboDeps { secrets: SecretStore; db: () => Db; get: typeof jumboBridge.get; clearSession: () => Promise<void> }
const defaults = (): JumboDeps => ({
  secrets: { get: getSecret, set: setSecret, del: deleteSecret }, db: getDb,
  get: (path, headers) => jumboBridge.get(path, headers), clearSession: () => jumboBridge.clearSession(),
});

const MARKER = 'jumbo.signedIn';
const PAGE = 10;
const MAX_PAGES = 10;
const COMPLETED = ['DELIVERED', 'COMPLETED', 'PICKED_UP'];
const HEADERS = { 'apollographql-client-name': cfg.clientName, 'apollographql-client-version': cfg.clientVersion, 'x-source': cfg.clientName, 'content-type': 'application/json' };

// A timestamp as epoch ms: a number or an all-digit string is epoch ms, anything else is an ISO date. NaN when unreadable.
const when = (v: Num | undefined | null): number => (typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : Date.parse(String(v)));
const cents = (o: OnlineOrder) => Math.round(Number(o.totalToPayMoneyType?.amount ?? 0) * 100);

const gqlPath = (op: string, sha: string, variables: unknown) =>
  `${cfg.graphql}?operationName=${op}&variables=${encodeURIComponent(JSON.stringify(variables))}`
  + `&extensions=${encodeURIComponent(JSON.stringify({ persistedQuery: { version: 1, sha256Hash: sha } }))}`;

type Num = number | string;
interface StoreReceipt { transactionId: string; purchaseEndOn: Num; store?: { name?: string } }
interface OnlineOrder { orderId: Num; deliveryDate: Num; status: string; totalToPayMoneyType?: { amount: Num } }
interface Reply { data?: { storeReceipts?: { receipts?: StoreReceipt[] }; onlineOrders?: { orders?: OnlineOrder[] }; receipt?: { receiptImage?: { image?: unknown }; store?: { name?: string }; purchaseEndOn?: Num } }; errors?: { message?: string; extensions?: { code?: string } }[] }

// Reads store receipts too, so its signed-out sub says so. Brand colours are third-party (drift-check marker kept).
export const descriptor: SourceDescriptor = {
  id: 'jumbo', name: 'Jumbo', shortName: 'Jumbo', kind: 'store', auth: 'webview_oauth',
  brand: { color: '#EEB717', fg: '#222222' }, // eslint-disable-line design
  loginUrl: 'about:blank', signedOutSub: 'store-receipts-and-online-orders', host: JumboHost, chain: { pattern: /jumbo/i, label: 'Jumbo' }, merchantAliases: ['jumbo', 'jumbo supermarkten'],
};

export function createJumboSource(deps: JumboDeps = defaults()): ReceiptSource {
  const loggedOut = async () => {
    await deps.secrets.del(MARKER);
    await upsertSourceRow(deps.db(), { sourceId: 'jumbo', status: 'not_logged_in' });
    return new NotLoggedIn('jumbo');
  };
  // One query through the bridge, its failures as the source's errors. BridgeUnavailable passes through untouched.
  async function query(op: string, sha: string, variables: unknown): Promise<NonNullable<Reply['data']>> {
    const { status, body } = await deps.get(gqlPath(op, sha, variables), HEADERS);
    if (status === 401 && body.includes('No client headers')) throw new StoreLoginError('jumbo', 'changed', 'no client headers');
    if (status === 401 || status === 403) throw await loggedOut();
    if (status < 200 || status >= 300) throw new StoreHttpError('jumbo', status);
    let reply: Reply;
    try { reply = JSON.parse(body) as Reply; } catch { throw await loggedOut(); } // an HTML reply is the sign-in page
    const codes = (reply.errors ?? []).map((e) => `${e.extensions?.code ?? ''} ${e.message ?? ''}`);
    if (codes.some((c) => c.includes('PersistedQueryNotFound'))) throw new StoreLoginError('jumbo', 'changed', 'PersistedQueryNotFound');
    if (codes.some((c) => c.includes('UNAUTHENTICATED'))) throw await loggedOut();
    return reply.data ?? {};
  }

  return {
    id: descriptor.id, displayName: descriptor.name, auth: descriptor.auth, merchantAliases: descriptor.merchantAliases,
    async login(ctx) {
      await ctx.openWebView({ startUrl: 'https://www.jumbo.com/api/auth/login?sourceUrl=%2Faccount%2Fmijn%2Fjumbo', redirectPrefix: 'https://www.jumbo.com/account/mijn', title: 'Jumbo', keepSession: true });
      await deps.secrets.set(MARKER, new Date().toISOString());
      await upsertSourceRow(deps.db(), { sourceId: 'jumbo', status: 'ok', lastError: null, consecutiveFailures: 0 });
    },
    async logout() {
      await deps.clearSession();
      await deps.secrets.del(MARKER);
      await upsertSourceRow(deps.db(), { sourceId: 'jumbo', status: 'not_logged_in', lastError: null, consecutiveFailures: 0 });
    },
    async health(db) {
      const row = await getSourceRow(db, 'jumbo');
      const marked = !!(await deps.secrets.get(MARKER));
      return { loggedIn: marked && row?.status !== 'not_logged_in', lastSyncAt: row?.lastSync ?? null, lastError: row?.lastError ?? null, consecutiveFailures: row?.consecutiveFailures ?? 0 };
    },
    async listReceipts(since) {
      const out: ReceiptSummary[] = [];
      let receiptsDone = false, ordersDone = false;
      for (let page = 0; page < MAX_PAGES && !(receiptsDone && ordersDone); page++) {
        const data = await query('OnlineOrdersAndStoreReceipts', cfg.queries.list, {
          ordersInput: { offset: page * PAGE, limit: PAGE, direction: 'DESC', sortBy: 'deliveryDate', statusCategory: 'CLOSED' }, page, pageSize: PAGE,
        });
        const receipts = data.storeReceipts?.receipts ?? [], orders = data.onlineOrders?.orders ?? [];
        for (const r of receipts) {
          const at = when(r.purchaseEndOn);
          if (Number.isNaN(at)) { log.warn('jumbo.receipt date unreadable'); continue; }
          if (at < since.getTime()) { receiptsDone = true; continue; }
          out.push({ externalId: `r:${r.transactionId}`, purchasedAt: amsterdamDay(new Date(at)), totalCents: null, store: r.store?.name ?? null });
        }
        for (const o of orders) {
          const at = when(o.deliveryDate);
          if (Number.isNaN(at)) { log.warn('jumbo.order date unreadable'); continue; }
          if (at < since.getTime()) { ordersDone = true; continue; }
          if (COMPLETED.includes(o.status)) out.push({ externalId: `o:${o.orderId}`, purchasedAt: amsterdamDay(new Date(at)), totalCents: cents(o) });
        }
        if (receipts.length < PAGE) receiptsDone = true;
        if (orders.length < PAGE) ordersDone = true;
      }
      return out;
    },
    async getReceipt(id) {
      const kind = id.slice(0, 2), key = id.slice(2);
      if (kind === 'o:') {
        // ponytail: no order-detail query captured yet (owner has no delivered order); the total is looked up in the list.
        const o = await findOrder(key);
        const total = cents(o);
        const at = when(o.deliveryDate);
        if (Number.isNaN(at)) throw new StoreHttpError('jumbo', 422);
        const receipt: NormalisedReceipt = { merchant: 'Jumbo', store: 'online', purchased_at: amsterdamDay(new Date(at)), currency: 'EUR', total_cents: total, confidence: 1, items: [{ name: 'Online order', qty: 1, unit: null, unit_price_cents: total, line_total_cents: total, discount_cents: 0 }] };
        return { ...receipt, raw: JSON.stringify({ orderId: String(o.orderId), status: o.status }) };
      }
      const data = await query('GetDigitalReceipt', cfg.queries.receipt, { transactionId: key });
      const r = data.receipt;
      if (!r) throw new StoreHttpError('jumbo', 404);
      // Live, `image` is the till print as a JSON string (receiptImage.type 'JSON').
      let image = r.receiptImage?.image;
      if (typeof image === 'string') { try { image = JSON.parse(image); } catch { throw new StoreHttpError('jumbo', 422); } }
      const lines = tillLines(image);
      const till = parseJumboTill(lines);
      return { merchant: 'Jumbo', store: r.store?.name ?? null, purchased_at: Number.isNaN(when(r.purchaseEndOn)) ? null : amsterdamDay(new Date(when(r.purchaseEndOn))), currency: 'EUR', total_cents: till.total_cents, items: till.items, confidence: 1, raw: lines.join('\n') } as NormalisedReceipt & { raw: string };
    },
  };

  // An order's total comes from the list (no detail query): the same paged read, stopping at the order.
  async function findOrder(orderId: string): Promise<OnlineOrder> {
    for (let page = 0; page < MAX_PAGES; page++) {
      const data = await query('OnlineOrdersAndStoreReceipts', cfg.queries.list, {
        ordersInput: { offset: page * PAGE, limit: PAGE, direction: 'DESC', sortBy: 'deliveryDate', statusCategory: 'CLOSED' }, page, pageSize: PAGE,
      });
      const orders = data.onlineOrders?.orders ?? [];
      const hit = orders.find((o) => String(o.orderId) === orderId);
      if (hit) return hit;
      if (orders.length < PAGE) break;
    }
    throw new StoreHttpError('jumbo', 404);
  }
}

export const jumboSource = createJumboSource();
export const source = jumboSource;
