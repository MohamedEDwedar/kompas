import { makeTestDb } from '@/data/__tests__/testDb';
import { getSourceRow } from '@/data/repos/receiptSources';
import cfg from '../../../../config/jumbo.json';
import { BridgeUnavailable, jumboBridge } from '../providers/jumbo/bridge';
import { createJumboSource } from '../providers/jumbo';
import { parseJumboTill, tillLines } from '../providers/jumbo/till';
import { receiptSources } from '../registry';
import { NotLoggedIn } from '../source';

// The bridge (Task 2) and the till parser (Task 1) are faked by their signatures.
jest.mock('../providers/jumbo/bridge', () => {
  class BridgeUnavailable extends Error {}
  return { BridgeUnavailable, bridgeDemand: { want: jest.fn() }, jumboBridge: { get: jest.fn(), clearSession: jest.fn(async () => {}) } };
});
jest.mock('../providers/jumbo/till', () => ({ tillLines: jest.fn(), parseJumboTill: jest.fn() }));

const get = jumboBridge.get as jest.Mock;
const memSecrets = (init: Record<string, string> = {}) => { const m = new Map(Object.entries(init)); return { get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: string) => { m.set(k, v); }, delete: async (k: string) => { m.delete(k); }, m }; };
const reply = (data: unknown, status = 200) => ({ status, body: JSON.stringify({ data }) });
const make = () => { const { db } = makeTestDb(); const secrets = memSecrets(); return { db, secrets, src: createJumboSource({ secrets, db: () => db, get: jumboBridge.get, clearSession: jumboBridge.clearSession }) }; };
const rcpt = (n: number, iso: string) => ({ transactionId: `t${n}`, purchaseEndOn: iso, store: { name: 'Jumbo Veghel' } });
const day = (i: number) => new Date(Date.UTC(2026, 8, 30 - i, 10)).toISOString();
const since = new Date('2026-08-01T00:00:00Z');
beforeEach(() => { get.mockReset(); (jumboBridge.clearSession as jest.Mock).mockClear(); });

test('the list query: operation, hash from config, variables, and the client headers', async () => {
  get.mockResolvedValue(reply({ storeReceipts: { receipts: [] }, onlineOrders: { orders: [] } }));
  await make().src.listReceipts(since);
  const [path, headers] = get.mock.calls[0];
  const u = new URL(`https://www.jumbo.com${path}`);
  expect(u.pathname).toBe('/api/graphql');
  expect(u.searchParams.get('operationName')).toBe('OnlineOrdersAndStoreReceipts');
  expect(JSON.parse(u.searchParams.get('extensions')!)).toEqual({ persistedQuery: { version: 1, sha256Hash: cfg.queries.list } });
  expect(JSON.parse(u.searchParams.get('variables')!)).toEqual({ ordersInput: { offset: 0, limit: 10, direction: 'DESC', sortBy: 'deliveryDate', statusCategory: 'CLOSED' }, page: 0, pageSize: 10 });
  expect(headers).toEqual({ 'apollographql-client-name': cfg.clientName, 'apollographql-client-version': cfg.clientVersion, 'x-source': cfg.clientName, 'content-type': 'application/json' });
});

test('store receipts and completed online orders map to summaries; open and cancelled orders are skipped', async () => {
  get.mockResolvedValue(reply({
    storeReceipts: { receipts: [rcpt(1, '2026-09-30T22:30:00Z')] }, // 1 Oct 00:30 in Amsterdam
    onlineOrders: { orders: [
      { orderId: 'A', deliveryDate: '2026-09-20T10:00:00Z', status: 'DELIVERED', totalToPayMoneyType: { amount: 45.67 } },
      { orderId: 'B', deliveryDate: '2026-09-21T10:00:00Z', status: 'CANCELLED', totalToPayMoneyType: { amount: 10 } },
      { orderId: 'C', deliveryDate: '2026-09-22T10:00:00Z', status: 'OPEN', totalToPayMoneyType: { amount: 10 } },
    ] },
  }));
  expect(await make().src.listReceipts(since)).toEqual([
    { externalId: 'r:t1', purchasedAt: '2026-10-01', totalCents: null, store: 'Jumbo Veghel' },
    { externalId: 'o:A', purchasedAt: '2026-09-20', totalCents: 4567 },
  ]);
});

test('paging stops at the first receipt older than since', async () => {
  const full = Array.from({ length: 10 }, (_, i) => rcpt(i, day(i)));
  const old = [rcpt(20, '2026-09-01T10:00:00Z'), rcpt(21, '2026-07-15T10:00:00Z'), rcpt(22, '2026-07-14T10:00:00Z')];
  get.mockResolvedValueOnce(reply({ storeReceipts: { receipts: full }, onlineOrders: { orders: [] } }))
    .mockResolvedValueOnce(reply({ storeReceipts: { receipts: [...old, ...full.slice(0, 7)] }, onlineOrders: { orders: [] } }));
  const out = await make().src.listReceipts(since);
  expect(get).toHaveBeenCalledTimes(2);
  expect(out.map((s) => s.externalId)).toContain('r:t20');
  expect(out.map((s) => s.externalId)).not.toContain('r:t21');
});

test('paging stops at 10 pages', async () => {
  const full = Array.from({ length: 10 }, (_, i) => rcpt(i, day(i)));
  get.mockResolvedValue(reply({ storeReceipts: { receipts: full }, onlineOrders: { orders: [] } }));
  await make().src.listReceipts(since);
  expect(get).toHaveBeenCalledTimes(10);
});

test("getReceipt('r:…') reads GetDigitalReceipt through the till parser; raw is the lines", async () => {
  const lines = ['OMSCHRIJVING   BEDRAG IN EUR', 'MELK 1,29', 'Totaal 40,03'];
  const items = Array.from({ length: 15 }, (_, i) => ({ name: `P${i}`, qty: 1, unit: null, unit_price_cents: null, line_total_cents: 100, discount_cents: 0 }));
  (tillLines as jest.Mock).mockReturnValue(lines);
  (parseJumboTill as jest.Mock).mockReturnValue({ items, total_cents: 4003 });
  const print = { documents: [{ documents: [{ printSections: [{ textObjects: [{ textLines: lines.map((t) => ({ texts: [{ text: t }] })) }] }] }] }] };
  get.mockResolvedValue(reply({ receipt: { receiptImage: { type: 'JSON', image: JSON.stringify(print) }, store: { name: 'Jumbo Veghel' }, purchaseEndOn: '2026-10-03T14:00:00Z' } }));
  const r = await make().src.getReceipt('r:t9');
  const u = new URL(`https://www.jumbo.com${get.mock.calls[0][0]}`);
  expect(u.searchParams.get('operationName')).toBe('GetDigitalReceipt');
  expect(JSON.parse(u.searchParams.get('variables')!)).toEqual({ transactionId: 't9' });
  expect(JSON.parse(u.searchParams.get('extensions')!).persistedQuery.sha256Hash).toBe(cfg.queries.receipt);
  expect(tillLines).toHaveBeenCalledWith(print); // the live image is a JSON string; the parsed object reaches tillLines
  expect(parseJumboTill).toHaveBeenCalledWith(lines);
  expect(r).toMatchObject({ merchant: 'Jumbo', store: 'Jumbo Veghel', purchased_at: '2026-10-03', total_cents: 4003, raw: lines.join('\n') });
  expect(r.items).toHaveLength(15);
});

test('an unparseable receipt image is a 422 the sync skips', async () => {
  get.mockResolvedValue(reply({ receipt: { receiptImage: { type: 'JSON', image: '{not json' }, purchaseEndOn: '2026-10-03T14:00:00Z' } }));
  await expect(make().src.getReceipt('r:t9')).rejects.toMatchObject({ status: 422 });
});

test('live types: numeric orderId, string amount, epoch-ms dates (number or digit string) and ISO dates all read', async () => {
  const ms = Date.parse('2026-09-20T10:00:00Z');
  get.mockResolvedValue(reply({
    storeReceipts: { receipts: [rcpt(1, String(Date.parse('2026-09-30T10:00:00Z'))), rcpt(2, 'garbage'), rcpt(3, Date.parse('2026-09-29T10:00:00Z') as never)] },
    onlineOrders: { orders: [{ orderId: 6200594064, deliveryDate: ms, status: 'DELIVERED', totalToPayMoneyType: { amount: '59.01' } }] },
  }));
  const { src } = make();
  expect(await src.listReceipts(since)).toEqual([
    { externalId: 'r:t1', purchasedAt: '2026-09-30', totalCents: null, store: 'Jumbo Veghel' },
    { externalId: 'r:t3', purchasedAt: '2026-09-29', totalCents: null, store: 'Jumbo Veghel' },
    { externalId: 'o:6200594064', purchasedAt: '2026-09-20', totalCents: 5901 },
  ]);
  expect(await src.getReceipt('o:6200594064')).toMatchObject({ purchased_at: '2026-09-20', total_cents: 5901 });
});

test("getReceipt('o:…') is one Online order line with the order's total", async () => {
  get.mockResolvedValue(reply({ storeReceipts: { receipts: [] }, onlineOrders: { orders: [{ orderId: 'A', deliveryDate: '2026-09-20T10:00:00Z', status: 'DELIVERED', totalToPayMoneyType: { amount: 45.67 } }] } }));
  const r = await make().src.getReceipt('o:A');
  expect(r).toMatchObject({ merchant: 'Jumbo', purchased_at: '2026-09-20', total_cents: 4567 });
  expect(r.items).toEqual([{ name: 'Online order', qty: 1, unit: null, unit_price_cents: 4567, line_total_cents: 4567, discount_cents: 0 }]);
});

test('401 "No client headers" and PersistedQueryNotFound mean the site changed', async () => {
  const { src } = make();
  get.mockResolvedValueOnce({ status: 401, body: 'No client headers' });
  await expect(src.listReceipts(since)).rejects.toMatchObject({ failure: 'changed' });
  get.mockResolvedValueOnce({ status: 200, body: JSON.stringify({ errors: [{ message: 'PersistedQueryNotFound' }] }) });
  await expect(src.listReceipts(since)).rejects.toMatchObject({ failure: 'changed' });
});

test('any other 401 is signed out: NotLoggedIn, the marker and health cleared', async () => {
  const { src, db, secrets } = make();
  await src.login({ openWebView: async () => 'https://www.jumbo.com/account/mijn' });
  expect((await src.health(db)).loggedIn).toBe(true);
  get.mockResolvedValue({ status: 401, body: '{}' });
  await expect(src.listReceipts(since)).rejects.toBeInstanceOf(NotLoggedIn);
  expect(secrets.m.has('jumbo.signedIn')).toBe(false);
  expect((await getSourceRow(db, 'jumbo'))?.status).toBe('not_logged_in');
  expect((await src.health(db)).loggedIn).toBe(false);
});

test('BridgeUnavailable propagates as itself', async () => {
  get.mockRejectedValue(new BridgeUnavailable());
  await expect(make().src.listReceipts(since)).rejects.toBeInstanceOf(BridgeUnavailable);
});

test('login opens jumbo.com with a kept session and stores only a time marker; logout clears both', async () => {
  const { src, secrets, db } = make();
  expect((await src.health(db)).loggedIn).toBe(false);
  const open = jest.fn(async () => 'https://www.jumbo.com/account/mijn/jumbo');
  await src.login({ openWebView: open });
  expect(open).toHaveBeenCalledWith({ startUrl: 'https://www.jumbo.com/api/auth/login?sourceUrl=%2Faccount%2Fmijn%2Fjumbo', redirectPrefix: 'https://www.jumbo.com/account/mijn', title: 'Jumbo', keepSession: true });
  expect([...secrets.m.keys()]).toEqual(['jumbo.signedIn']);
  expect(Number.isNaN(Date.parse(secrets.m.get('jumbo.signedIn')!))).toBe(false);
  expect(src.auth).toBe('webview_oauth');
  await src.logout();
  expect(jumboBridge.clearSession).toHaveBeenCalled();
  expect(secrets.m.size).toBe(0);
  expect((await src.health(db)).loggedIn).toBe(false);
});

test('Jumbo is in the registry after Albert Heijn', () => {
  expect(receiptSources().map((s) => s.id)).toEqual(['photo', 'lidl', 'ah', 'jumbo', 'mail']);
});
