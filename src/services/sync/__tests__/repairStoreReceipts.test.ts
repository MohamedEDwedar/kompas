import { makeTestDb } from '@/data/__tests__/testDb';
import { insertReceipt } from '@/data/repos/receipts';
import { getSetting } from '@/data/repos/settings';
import { insertMailAccount, insertMessage, markProcessed } from '@/data/repos/mail';
import { mailMessages, purchases, receiptItems, receipts } from '@/data/schema';
import { asc, eq } from 'drizzle-orm';
import type { ReceiptSource } from '@/integrations/receipts/source';
import { NotLoggedIn } from '@/integrations/receipts/source';
import { StoreAuthError, StoreHttpError } from '@/integrations/receipts/storeAuth';
import * as rekey from '../steps/rekeyCardRows';
import * as repair from '../steps/repairStoreReceipts';
import { REKEY_MARKER } from '../steps/rekeyCardRows';
import { repairStoreReceipts, REPAIR_MARKER } from '../steps/repairStoreReceipts';
import { runRepairs } from '../steps/repairs';
import * as classify from '@/integrations/receipts/classify';
import * as names from '@/integrations/receipts/productNames';

const NOW = new Date('2026-10-04T08:00:00Z');
const good = { merchant: 'Lidl', store: 'Veghel', purchased_at: '2026-10-03', currency: 'EUR', total_cents: 1398, confidence: 1,
  items: [{ name: 'Kinder jurk', qty: 1, unit: null, unit_price_cents: null, line_total_cents: 699, discount_cents: 0 }, { name: 'Kinder jurk', qty: 1, unit: null, unit_price_cents: null, line_total_cents: 699, discount_cents: 0 }], raw: '<html/>' };
function lidl(loggedIn = true, getReceipt: jest.Mock = jest.fn(async () => good)): ReceiptSource {
  return { id: 'lidl', displayName: 'Lidl Plus', auth: 'webview_oauth', merchantAliases: [], login: jest.fn(), logout: jest.fn(),
    health: async () => ({ loggedIn, lastSyncAt: null, lastError: null, consecutiveFailures: 0 }), listReceipts: async () => [], getReceipt } as unknown as ReceiptSource;
}
// A receipt as syncReceipts stored it: its lines, and raw_json holding the same items (unless a test says otherwise).
const line = { name: 'Kinder jurk', qty: 1, unit: null, unit_price_cents: null, line_total_cents: 699, discount_cents: 0 };
async function stored(db: any, n: number, opts: { rawJson?: string; status?: 'parsed' | 'needs_review' } = {}) {
  const rawJson = opts.rawJson ?? JSON.stringify({ merchant: 'Lidl', total_cents: 1398, items: Array.from({ length: n }, () => line) });
  const { id } = await insertReceipt(db, { source: 'lidl', externalId: 't1', merchant: 'Lidl', store: 'Veghel', purchasedAt: '2026-10-03', totalCents: 1398, imagePath: null, rawJson, status: opts.status ?? 'parsed' },
    Array.from({ length: n }, () => ({ name: 'Kinder jurk', qty: 1, unitPriceCents: null, lineTotalCents: 699, discountCents: 0 })));
  return id;
}
const linesOf = async (db: any, id: number) => db.select().from(receiptItems).where(eq(receiptItems.receiptId, id)).orderBy(asc(receiptItems.id));

// Shops repair Task 6: stored Lidl receipts are fetched again and their lines replaced, once.
test('a stored Lidl receipt with repeated lines gets its real lines; a second run changes nothing', async () => {
  const { db } = makeTestDb();
  const id = await stored(db, 4);
  const src = lidl();
  expect(await repairStoreReceipts(db, { now: NOW, sources: [src] })).toEqual({ repaired: 1, flagged: 0, skipped: 0, done: true });
  expect((await linesOf(db, id)).length).toBe(2);
  expect((await db.select().from(receipts))[0].rawSource).toBe('<html/>');
  expect(await getSetting(db, REPAIR_MARKER)).toBe('done');
  expect(await repairStoreReceipts(db, { now: NOW, sources: [src] })).toEqual({ repaired: 0, flagged: 0, skipped: 0, done: true });
  expect(src.getReceipt).toHaveBeenCalledTimes(1);
});

test('the repair takes the store from the fresh receipt when it has one, else keeps the stored one', async () => {
  const { db } = makeTestDb();
  await stored(db, 4);
  await repairStoreReceipts(db, { now: NOW, sources: [lidl(true, jest.fn(async () => ({ ...good, store: 'Sint-Oedenrode' })))] });
  expect((await db.select().from(receipts))[0].store).toBe('Sint-Oedenrode');
  const other = makeTestDb().db;
  await stored(other, 4);
  await repairStoreReceipts(other, { now: NOW, sources: [lidl(true, jest.fn(async () => ({ ...good, store: null })))] });
  expect((await other.select().from(receipts))[0].store).toBe('Veghel');
});

// Fix round 1: an owner's edit is any difference between the stored lines and raw_json.items (an old device's Review
// edits carry no kind_source mark).
test('a line name edited without a mark (as on an old device) is flagged, its lines and raw_json unchanged', async () => {
  const { db } = makeTestDb();
  const id = await stored(db, 4);
  const [first] = await linesOf(db, id);
  await db.update(receiptItems).set({ name: 'Kinderjurk roze' }).where(eq(receiptItems.id, first.id));
  const before = (await db.select().from(receipts))[0].rawJson;
  const src = lidl();
  expect(await repairStoreReceipts(db, { now: NOW, sources: [src] })).toEqual({ repaired: 0, flagged: 1, skipped: 0, done: true });
  expect((await linesOf(db, id)).map((l: any) => l.name)).toEqual(['Kinderjurk roze', 'Kinder jurk', 'Kinder jurk', 'Kinder jurk']);
  const [row] = await db.select().from(receipts);
  expect([row.status, row.rawJson]).toEqual(['needs_review', before]);
  expect(src.getReceipt).not.toHaveBeenCalled();
});

test('a line the owner added is flagged', async () => {
  const { db } = makeTestDb();
  const id = await stored(db, 4);
  await db.insert(receiptItems).values({ receiptId: id, name: 'Brood', lineTotalCents: 249 });
  expect(await repairStoreReceipts(db, { now: NOW, sources: [lidl()] })).toEqual({ repaired: 0, flagged: 1, skipped: 0, done: true });
  expect((await linesOf(db, id)).length).toBe(5);
});

test('a category correction alone (kind_source manual, names and totals as sent) does not block the repair', async () => {
  const { db } = makeTestDb();
  const id = await stored(db, 4);
  const [first] = await linesOf(db, id);
  await db.update(receiptItems).set({ kindSource: 'manual' }).where(eq(receiptItems.id, first.id));
  expect(await repairStoreReceipts(db, { now: NOW, sources: [lidl()] })).toEqual({ repaired: 1, flagged: 0, skipped: 0, done: true });
  expect((await linesOf(db, id)).length).toBe(2);
});

test('an unreadable raw_json, or one without items, is flagged and never replaced', async () => {
  for (const rawJson of ['not json', '{}']) {
    const { db } = makeTestDb();
    const id = await stored(db, 4, { rawJson });
    expect(await repairStoreReceipts(db, { now: NOW, sources: [lidl()] })).toEqual({ repaired: 0, flagged: 1, skipped: 0, done: true });
    expect((await linesOf(db, id)).length).toBe(4);
  }
});

test('a confirmed receipt stays confirmed when its new lines add up; otherwise it goes to review', async () => {
  for (const [fresh, status] of [[good, 'confirmed'], [{ ...good, total_cents: 4993 }, 'needs_review']] as const) {
    const { db } = makeTestDb();
    const id = await stored(db, 4);
    await db.update(receipts).set({ status: 'confirmed' }).where(eq(receipts.id, id));
    expect(await repairStoreReceipts(db, { now: NOW, sources: [lidl(true, jest.fn(async () => fresh))] })).toEqual({ repaired: 1, flagged: 0, skipped: 0, done: true });
    expect((await db.select().from(receipts))[0].status).toBe(status);
  }
});

test('logged out: nothing happens and the repair waits for the next sync', async () => {
  const { db } = makeTestDb();
  await stored(db, 4);
  expect(await repairStoreReceipts(db, { now: NOW, sources: [lidl(false)] })).toEqual({ repaired: 0, flagged: 0, skipped: 0, done: false });
  expect(await getSetting(db, REPAIR_MARKER)).toBeNull();
});

test('a failure halfway resumes after the last receipt done, never replacing one twice', async () => {
  const { db } = makeTestDb();
  await stored(db, 4);
  await insertReceipt(db, { source: 'lidl', externalId: 't2', merchant: 'Lidl', store: 'Veghel', purchasedAt: '2026-10-02', totalCents: 1398, imagePath: null, rawJson: '{"items":[]}', status: 'parsed' }, []);
  const flaky = jest.fn(async (ext: string) => { if (ext === 't2') throw new TypeError('offline'); return good; });
  expect(await repairStoreReceipts(db, { now: NOW, sources: [lidl(true, flaky)] })).toEqual({ repaired: 1, flagged: 0, skipped: 0, done: false });
  const ok = jest.fn(async () => good);
  expect(await repairStoreReceipts(db, { now: NOW, sources: [lidl(true, ok)] })).toEqual({ repaired: 1, flagged: 0, skipped: 0, done: true });
  expect(ok).toHaveBeenCalledTimes(1);
  expect(ok).toHaveBeenCalledWith('t2');
});

// Final review C1: receipt ids are global across sources, so each source keeps its own progress.
async function storedFor(db: any, source: 'lidl' | 'ah', externalId: string) {
  const { id } = await insertReceipt(db, { source, externalId, merchant: 'Shop', store: null, purchasedAt: '2026-10-03', totalCents: 1398, imagePath: null,
    rawJson: JSON.stringify({ items: [line, line, line] }), status: 'parsed' },
    [line, line, line].map(() => ({ name: 'Kinder jurk', qty: 1, unitPriceCents: null, lineTotalCents: 699, discountCents: 0 })));
  return id;
}
const ahSource = (loggedIn = true, getReceipt: jest.Mock = jest.fn(async () => good)) => ({ ...lidl(loggedIn, getReceipt), id: 'ah' }) as ReceiptSource;

test('interleaved ids: an AH receipt with a lower id than a Lidl one is still repaired', async () => {
  const { db } = makeTestDb();
  await storedFor(db, 'ah', 'a1');
  await storedFor(db, 'lidl', 'l1');
  const l = lidl(); const a = ahSource();
  expect(await repairStoreReceipts(db, { now: NOW, sources: [l, a] })).toEqual({ repaired: 2, flagged: 0, skipped: 0, done: true });
  expect(l.getReceipt).toHaveBeenCalledTimes(1);
  expect(a.getReceipt).toHaveBeenCalledTimes(1);
});

test('resume across sources: Lidl logged out while AH is repaired; Lidl is repaired once it signs in', async () => {
  const { db } = makeTestDb();
  await storedFor(db, 'lidl', 'l1');
  await storedFor(db, 'ah', 'a1');
  expect(await repairStoreReceipts(db, { now: NOW, sources: [lidl(false), ahSource()] })).toEqual({ repaired: 1, flagged: 0, skipped: 0, done: false });
  expect(await getSetting(db, REPAIR_MARKER)).toBeNull();
  const l = lidl();
  expect(await repairStoreReceipts(db, { now: NOW, sources: [l, ahSource()] })).toEqual({ repaired: 1, flagged: 0, skipped: 0, done: true });
  expect(l.getReceipt).toHaveBeenCalledWith('l1');
});

// Final review I1: a run killed between inserting the new lines and deleting the old ones must not look like an owner edit.
test('a run interrupted while replacing a receipt re-fetches it next time instead of flagging it', async () => {
  const { db } = makeTestDb();
  const id = await stored(db, 4);
  let armed = true;
  const killed = new Proxy(db, { get(t: any, k) {
    const v = Reflect.get(t, k);
    if (k === 'delete' && armed) { armed = false; return () => { throw new Error('killed'); }; }
    return typeof v === 'function' ? v.bind(t) : v;
  } });
  expect(await repairStoreReceipts(killed, { now: NOW, sources: [lidl()] })).toEqual({ repaired: 0, flagged: 0, skipped: 0, done: false });
  expect((await linesOf(db, id)).length).toBe(6);
  const again = lidl();
  expect(await repairStoreReceipts(db, { now: NOW, sources: [again] })).toEqual({ repaired: 1, flagged: 0, skipped: 0, done: true });
  expect(again.getReceipt).toHaveBeenCalledTimes(1);
  expect((await linesOf(db, id)).length).toBe(2);
  expect((await db.select().from(receipts))[0].status).toBe('parsed');
});

// Final review I2: a receipt that can never be fetched must not block the rest; a store that is down must stop the run.
test('a 404 receipt is skipped and left as it was; the next one is repaired and the repair finishes', async () => {
  const { db } = makeTestDb();
  const bad = await storedFor(db, 'lidl', 'gone');
  await storedFor(db, 'lidl', 'ok');
  const get = jest.fn(async (ext: string) => { if (ext === 'gone') throw new StoreHttpError('lidl', 404); return good; });
  expect(await repairStoreReceipts(db, { now: NOW, sources: [lidl(true, get)] })).toEqual({ repaired: 1, flagged: 0, skipped: 1, done: true });
  expect((await linesOf(db, bad)).length).toBe(3);
  expect(await getSetting(db, REPAIR_MARKER)).toBe('done');
});

test('a normaliser error ("no articles") is permanent too', async () => {
  const { db } = makeTestDb();
  await storedFor(db, 'lidl', 'x');
  const get = jest.fn(async () => { throw new Error('lidl: no articles'); });
  expect(await repairStoreReceipts(db, { now: NOW, sources: [lidl(true, get)] })).toEqual({ repaired: 0, flagged: 0, skipped: 1, done: true });
});

test.each([
  ['HTTP 503', () => new StoreHttpError('lidl', 503)],
  ['HTTP 401', () => new StoreHttpError('lidl', 401)],
  ['StoreAuthError', () => new StoreAuthError('lidl')],
  ['NotLoggedIn', () => new NotLoggedIn('lidl')],
  ['network', () => new TypeError('Network request failed')],
])('%s stops the run without advancing, to retry next sync', async (_n, err) => {
  const { db } = makeTestDb();
  await storedFor(db, 'lidl', 'a');
  await storedFor(db, 'lidl', 'b');
  const get = jest.fn(async () => { throw err(); });
  expect(await repairStoreReceipts(db, { now: NOW, sources: [lidl(true, get)] })).toEqual({ repaired: 0, flagged: 0, skipped: 0, done: false });
  expect(get).toHaveBeenCalledTimes(1);
  const ok = jest.fn(async () => good);
  expect(await repairStoreReceipts(db, { now: NOW, sources: [lidl(true, ok)] })).toEqual({ repaired: 2, flagged: 0, skipped: 0, done: true });
});

// Final review: background work is bounded (AGENTS §7); the cursor makes the next call resume.
test('at most 40 receipts per call across sources: 45 pending are 40, then 5 and done', async () => {
  const { db } = makeTestDb();
  for (let n = 0; n < 25; n++) await storedFor(db, 'lidl', `l${n}`);
  for (let n = 0; n < 20; n++) await storedFor(db, 'ah', `a${n}`);
  const l = lidl(); const a = ahSource();
  expect(await repairStoreReceipts(db, { now: NOW, sources: [l, a] })).toEqual({ repaired: 40, flagged: 0, skipped: 0, done: false });
  expect(await getSetting(db, REPAIR_MARKER)).toBeNull();
  expect(await repairStoreReceipts(db, { now: NOW, sources: [l, a] })).toEqual({ repaired: 5, flagged: 0, skipped: 0, done: true });
  expect(await getSetting(db, REPAIR_MARKER)).toBe('done');
});

// The sync's one-time repairs: the card-row re-key, then the store receipts; with nothing to repair both finish.
test('runRepairs with nothing to repair reports no work and marks both repairs done', async () => {
  const { db } = makeTestDb();
  expect(await runRepairs(db, NOW)).toEqual({ receipts: 0, rekeyed: 0 });
  expect(await getSetting(db, REKEY_MARKER)).toBe('done');
  expect(await getSetting(db, REPAIR_MARKER)).toBe('done');
});

test('runRepairs: a failing re-key still lets the receipt repair run, then the step fails with that error', async () => {
  const { db } = makeTestDb();
  const k = jest.spyOn(rekey, 'rekeyCardRows').mockRejectedValue(new Error('rekey boom'));
  const r = jest.spyOn(repair, 'repairStoreReceipts').mockResolvedValue({ repaired: 3, flagged: 0, skipped: 0, done: true });
  try {
      await expect(runRepairs(db, NOW)).rejects.toMatchObject({ message: 'rekey boom', counts: { receipts: 3, rekeyed: 0 } });
      expect(r).toHaveBeenCalledTimes(1);
  } finally {
    k.mockRestore();
    r.mockRestore();
  }
});

// Shops repair (live, 4 Oct): AH's normaliser changed too (discounts, deposits), so stored AH receipts are fetched again.
test('a stored AH receipt is fetched again too', async () => {
  const { db } = makeTestDb();
  const { id } = await insertReceipt(db, { source: 'ah', externalId: 'ah1', merchant: 'Albert Heijn', store: null, purchasedAt: '2026-10-02', totalCents: 607, imagePath: null,
    rawJson: JSON.stringify({ items: [{ name: 'DRUIVEN WIT', line_total_cents: 827 }] }), status: 'parsed' },
    [{ name: 'DRUIVEN WIT', qty: 1, unitPriceCents: null, lineTotalCents: 827, discountCents: 0 }]);
  const fresh = { merchant: 'Albert Heijn', store: null, purchased_at: '2026-10-02', currency: 'EUR', total_cents: 607, confidence: 1,
    items: [{ name: 'DRUIVEN WIT', qty: 1, unit: null, unit_price_cents: null, line_total_cents: 827, discount_cents: 220 }] };
  const ah = { ...lidl(true, jest.fn(async () => fresh)), id: 'ah' } as ReceiptSource;
  expect(await repairStoreReceipts(db, { now: NOW, sources: [lidl(), ah] })).toEqual({ repaired: 1, flagged: 0, skipped: 0, done: true });
  expect((await linesOf(db, id)).map((l: any) => l.discountCents)).toEqual([220]);
});

test('runRepairs: replaced lines are classified, then their products translated', async () => {
  const { db } = makeTestDb();
  const order: string[] = [];
  const r = jest.spyOn(repair, 'repairStoreReceipts').mockResolvedValue({ repaired: 2, flagged: 0, skipped: 0, done: true });
  const c = jest.spyOn(classify, 'classifyPending').mockImplementation(async () => { order.push('classify'); return { receiptIds: [] }; });
  const t = jest.spyOn(names, 'translateProducts').mockImplementation(async () => { order.push('translate'); return 0; });
  try {
      expect(await runRepairs(db, NOW)).toEqual({ receipts: 2, rekeyed: 0 });
      expect(order).toEqual(['classify', 'translate']);
  } finally {
    r.mockRestore(); c.mockRestore(); t.mockRestore();
  }
});


test('a source whose descriptor has no repairReceipts is not repaired', async () => {
  jest.resetModules();
  try {
    jest.doMock('@/integrations/receipts/descriptors', () => ({ allDescriptors: () => [{ id: 'lidl', name: 'Lidl Plus' }] }));
    jest.doMock('@/integrations/receipts/registry', () => ({ receiptSources: () => [] }));
    const { repairStoreReceipts: repairIsolated } = require('../steps/repairStoreReceipts');
    const { makeTestDb: mk } = require('@/data/__tests__/testDb');
    const { db } = mk();
    const getReceipt = jest.fn(async () => good);
    await stored(db, 4);
    expect(await repairIsolated(db, { now: NOW, sources: [lidl(true, getReceipt)] })).toEqual({ repaired: 0, flagged: 0, skipped: 0, done: true });
    expect(getReceipt).not.toHaveBeenCalled();
  } finally { jest.dontMock('@/integrations/receipts/registry'); jest.dontMock('@/integrations/receipts/descriptors'); jest.resetModules(); }
});

// A source switched off in config still owns stored rows: the repair leaves the marker open until they are repaired.
test('a disabled source with pending rows keeps the marker open; with none, done', async () => {
  jest.resetModules();
  try {
    jest.doMock('../../../../config/receipts.json', () => ({ sources: [{ id: 'photo' }, { id: 'lidl', enabled: false }, { id: 'ah' }, { id: 'jumbo' }, { id: 'mail' }] }));
    const { repairStoreReceipts: repairIsolated } = require('../steps/repairStoreReceipts');
    const { makeTestDb: mk } = require('@/data/__tests__/testDb');
    const empty = mk().db;
    expect(await repairIsolated(empty, { now: NOW })).toMatchObject({ done: true }); // no rows at all
    expect(await getSetting(empty, REPAIR_MARKER)).toBe('done');
    const { db } = mk();
    await stored(db, 4);
    expect(await repairIsolated(db, { now: NOW })).toEqual({ repaired: 0, flagged: 0, skipped: 0, done: false });
    expect(await getSetting(db, REPAIR_MARKER)).not.toBe('done');
  } finally { jest.dontMock('../../../../config/receipts.json'); jest.resetModules(); }
});

// Mail marked 'error' during an outage is read again, once.
test('retryMailErrors resets only error rows without a purchase, and runs once', async () => {
  const { db } = makeTestDb();
  const acc = await insertMailAccount(db, { provider: 'gmail_api', address: 'a@b.c', display: 'a', status: 'connected', secretRef: 's', createdAt: 't' });
  const mk = async (id: string, cls: string, purchaseId: number | null) => {
    const m = await insertMessage(db, { mailAccountId: acc, messageId: id, sender: 'x@y.z', subject: 's', receivedAt: 't' });
    await markProcessed(db, m, cls, purchaseId, 't');
  };
  const [{ id: pid }] = await db.insert(purchases).values({ source: 'mail', merchant: 'bol', merchantKey: 'bol', createdAt: 't', purchasedAt: '2026-10-01', totalCents: 1, status: 'pending' } as any).returning({ id: purchases.id });
  await mk('err', 'error', null); await mk('okp', 'error', pid); await mk('inv', 'invoice', null);
  await runRepairs(db, NOW);
  const rows = async () => (await db.select().from(mailMessages)).map((r) => [r.messageId, r.classification, r.processedAt]);
  expect(await rows()).toEqual([['err', null, null], ['okp', 'error', 't'], ['inv', 'invoice', 't']]);
  await markProcessed(db, (await db.select().from(mailMessages))[0].id, 'error', null, 't2');
  await runRepairs(db, NOW);
  expect((await rows())[0]).toEqual(['err', 'error', 't2']);
});
