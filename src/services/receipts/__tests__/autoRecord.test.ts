import Database from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import migrations from '@/data/migrations/migrations';
import { receipts } from '@/data/schema';
import { getReceipt, insertManualReceipt, insertReceipt, replaceReceiptItems, updateItem } from '@/data/repos/receipts';
import { ReceiptSchema } from '@/integrations/receipts/schema';
import type { ReceiptSource, SourcedReceipt } from '@/integrations/receipts/source';
import raw from '../../../../tests/fixtures/receipts/01-synthetic/llm-response.json';
import { syncOneSource } from '@/services/sync/syncReceipts';
import { runReceiptPipeline } from '../ReceiptPipeline';

jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async () => null }));
const mockParse = jest.fn();
jest.mock('@/integrations/receipts/vision', () => ({ parseReceiptImages: (...a: unknown[]) => mockParse(...a) }));

// Auto-record (owner, 4 Oct 2026): every receipt is stored as recorded, from every source; a validation problem is a quiet note.
const now = new Date('2026-09-13T12:00:00+02:00');
const images = [{ uri: 'file:///receipts/2026/a.jpg', path: 'receipts/2026/a.jpg', width: 1200, height: 1600 }];
const lidl = ReceiptSchema.parse(raw);
const statusOf = async (d: Awaited<ReturnType<typeof db>>, id: number) => (await d.select({ s: receipts.status }).from(receipts).where(eq(receipts.id, id)))[0].s;
async function db() { const { db } = makeTestDb(); await seedTaxonomy(db); return db; }
const store = (total: number): ReceiptSource => ({
  id: 'lidl', displayName: 'Lidl Plus', auth: 'webview_oauth', merchantAliases: ['lidl'],
  async login() {}, async logout() {},
  async health() { return { loggedIn: true, lastSyncAt: null, lastError: null, consecutiveFailures: 0 }; },
  async listReceipts() { return [{ externalId: 'r1', purchasedAt: '2026-09-12', totalCents: total }]; },
  async getReceipt() { return { externalId: 'r1', merchant: 'Lidl', store: 'Veghel', purchased_at: '2026-09-12', currency: 'EUR', total_cents: total, items: [{ name: 'Melk', qty: 1, unit: null, unit_price_cents: null, line_total_cents: 3418, discount_cents: 0 }], confidence: 1 } as SourcedReceipt; },
} as unknown as ReceiptSource);

test('store source: lines that add up are recorded with no note', async () => {
  const d = await db();
  await syncOneSource(d, store(3418), new Date(0));
  const [r] = await d.select().from(receipts);
  expect([r.status, r.checkNote]).toEqual(['confirmed', null]);
});

test('store source: lines far from the total are recorded with the difference as a note', async () => {
  const d = await db();
  await syncOneSource(d, store(3918), new Date(0));
  const [r] = await d.select().from(receipts);
  expect(r.status).toBe('confirmed');
  expect((await getReceipt(d, r.id))!.note).toEqual({ reason: 'sum_mismatch', diffCents: 500 });
});

test('photo scan: a sum that does not add up is recorded with a note, not left to confirm', async () => {
  const d = await db();
  const off = { ...lidl, total_cents: 2000 };
  mockParse.mockResolvedValueOnce(off).mockResolvedValueOnce(off);
  const out = await runReceiptPipeline(d, images, now, () => {});
  expect(out).not.toHaveProperty('status');
  const r = (await getReceipt(d, out.receiptId))!;
  expect([await statusOf(d, r.id), r.note?.reason, r.note?.diffCents]).toEqual(['confirmed', 'sum_mismatch', 953]);
});

test('photo scan: a clean read is recorded with no note', async () => {
  const d = await db();
  mockParse.mockResolvedValueOnce(lidl);
  const out = await runReceiptPipeline(d, images, now, () => {});
  const r = (await getReceipt(d, out.receiptId))!;
  expect([await statusOf(d, r.id), r.note]).toEqual(['confirmed', null]);
});

test('manual entry is recorded', async () => {
  const d = await db();
  const id = await insertManualReceipt(d, null, '2026-09-13');
  expect(await statusOf(d, id)).toBe('confirmed');
});

test('insertReceipt and replaceReceiptItems keep status confirmed and store the note', async () => {
  const d = await db();
  const a = await insertReceipt(d, { source: 'photo', merchant: 'Lidl', store: null, purchasedAt: '2026-09-12', totalCents: 100, imagePath: null, rawJson: '{}', checkNote: { reason: 'no_items', diffCents: 100 } }, []);
  expect((await getReceipt(d, a.id))!.note).toEqual({ reason: 'no_items', diffCents: 100 });
  await replaceReceiptItems(d, a.id, { totalCents: 100, rawJson: '{}', rawSource: null, checkNote: null }, [{ name: 'x', qty: 1, unitPriceCents: 100, lineTotalCents: 100, discountCents: 0 }]);
  const r = (await getReceipt(d, a.id))!;
  expect([await statusOf(d, r.id), r.note]).toEqual(['confirmed', null]);
});

test('an item edit that makes the lines add up clears the note; a worse one updates it', async () => {
  const d = await db();
  const a = await insertReceipt(d, { source: 'photo', merchant: 'Lidl', store: null, purchasedAt: '2026-09-12', totalCents: 1000, imagePath: null, rawJson: '{}', checkNote: { reason: 'sum_mismatch', diffCents: 50 } }, [{ name: 'a', qty: 1, unitPriceCents: 950, lineTotalCents: 950, discountCents: 0 }]);
  await updateItem(d, a.itemIds[0], { name: 'a', lineTotalCents: 900 });
  expect((await getReceipt(d, a.id))!.note).toEqual({ reason: 'sum_mismatch', diffCents: 100 });
  await updateItem(d, a.itemIds[0], { name: 'a', lineTotalCents: 1000 });
  expect((await getReceipt(d, a.id))!.note).toBeNull();
});

// Migration 0033 on a phone that holds receipts waiting for a confirm.
test('0033 confirms parsed and needs_review receipts, keeps the known difference as a note, drops the open receipt alerts', () => {
  const bundle = migrations.migrations as Record<string, string>;
  const fresh = new Database(':memory:');
  for (const e of migrations.journal.entries.filter((e) => e.idx < 33)) for (const s of bundle[`m${String(e.idx).padStart(4, '0')}`].split('--> statement-breakpoint')) fresh.exec(s);
  const rc = (id: number, st: string, lines: number) => {
    fresh.exec(`insert into receipts (id, source, merchant, purchased_at, total_cents, status, created_at) values (${id}, 'photo', 'Lidl', '2026-09-12', 1000, '${st}', 't')`);
    if (lines) fresh.exec(`insert into receipt_items (receipt_id, name, qty, line_total_cents, discount_cents) values (${id}, 'x', 1, ${lines}, 0)`);
  };
  rc(1, 'parsed', 1000); rc(2, 'needs_review', 950); rc(3, 'confirmed', 700); rc(4, 'needs_review', 0);
  fresh.exec(`insert into alerts (kind, dedupe_key, payload_json, severity, created_at) values ('receipt_needs_review', 'receipt_needs_review:2', '{}', 'info', 't'), ('stale_data', 'stale', '{}', 'info', 't')`);
  for (const s of bundle.m0033.split('--> statement-breakpoint')) fresh.exec(s);
  expect(fresh.prepare('select id, status, check_note n from receipts order by id').all()).toEqual([
    { id: 1, status: 'confirmed', n: null },
    { id: 2, status: 'confirmed', n: '{"reason":"sum_mismatch","diffCents":50}' },
    { id: 3, status: 'confirmed', n: null },
    { id: 4, status: 'confirmed', n: '{"reason":"no_items","diffCents":1000}' },
  ]);
  expect(fresh.prepare('select kind from alerts').all()).toEqual([{ kind: 'stale_data' }]);
});

// One rule decides the note: a store receipt counts a line minus its discount (linesMatchTotal), at insert and after an edit.
test('a store receipt with discount_cents whose lines match gets no note when an unrelated line is renamed', async () => {
  const d = await db();
  const lines = [{ name: 'Pizza', qty: 1, unitPriceCents: 500, lineTotalCents: 500, discountCents: 100 }, { name: 'Melk', qty: 1, unitPriceCents: 100, lineTotalCents: 100, discountCents: 0 }];
  const a = await insertReceipt(d, { source: 'ah', externalId: 'x1', merchant: 'Albert Heijn', store: null, purchasedAt: '2026-09-12', totalCents: 500, imagePath: null, rawJson: '{}', checkNote: { reason: 'sum_mismatch', diffCents: 100 } }, lines);
  await updateItem(d, a.itemIds[1], { name: 'Halfvolle melk', lineTotalCents: 100 });
  expect((await getReceipt(d, a.id))!.note).toBeNull(); // 500 - 100 + 100 = 500: it adds up
  const b = await insertReceipt(d, { source: 'ah', externalId: 'x2', merchant: 'Albert Heijn', store: null, purchasedAt: '2026-09-12', totalCents: 500, imagePath: null, rawJson: '{}' }, lines);
  await updateItem(d, b.itemIds[1], { name: 'Melk 1L', lineTotalCents: 100 });
  expect((await getReceipt(d, b.id))!.note).toBeNull();
});

test('a store edit that really breaks the sum shows the store-rule difference', async () => {
  const d = await db();
  const a = await insertReceipt(d, { source: 'ah', externalId: 'x3', merchant: 'AH', store: null, purchasedAt: '2026-09-12', totalCents: 500, imagePath: null, rawJson: '{}' }, [{ name: 'Pizza', qty: 1, unitPriceCents: 500, lineTotalCents: 500, discountCents: 100 }, { name: 'Melk', qty: 1, unitPriceCents: 100, lineTotalCents: 100, discountCents: 0 }]);
  await updateItem(d, a.itemIds[1], { name: 'Melk', lineTotalCents: 300 });
  expect((await getReceipt(d, a.id))!.note).toEqual({ reason: 'sum_mismatch', diffCents: 200 });
});
