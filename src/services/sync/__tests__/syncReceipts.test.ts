import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { getSourceRow } from '@/data/repos/receiptSources';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { receiptItems, receipts } from '@/data/schema';
import { SourceUnavailable } from '@/integrations/receipts/source';
import { source as photoSource } from '@/integrations/receipts/providers/photo';
import { NotLoggedIn, type ReceiptSource, type SourcedReceipt } from '@/integrations/receipts/source';
import { buildAlertContext } from '@/services/alerts/context';
import { runRules } from '@/services/alerts/rules';
import { syncOneSource, syncReceipts } from '../syncReceipts';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async () => null })); // no AI: items stay unclassified

// Phase 7 Task 5 (phone spec §7 step 3, §9, §16.6): every logged-in store source, at most every 6 h.
const fakeSource = (over: Partial<ReceiptSource> & { id?: string } = {}): ReceiptSource => ({
  id: 'lidl', displayName: 'Lidl Plus', auth: 'webview_oauth', merchantAliases: ['lidl'],
  async login() {}, async logout() {},
  async health() { return { loggedIn: true, lastSyncAt: null, lastError: null, consecutiveFailures: 0 }; },
  async listReceipts() { return [{ externalId: 'r1', purchasedAt: '2026-09-12', totalCents: 3418 }]; },
  async getReceipt() { return { externalId: 'r1', merchant: 'Lidl', store: 'Veghel', purchased_at: '2026-09-12', currency: 'EUR', total_cents: 3418, items: [{ name: 'Melk', qty: 1, unit: null, unit_price_cents: null, line_total_cents: 3418, discount_cents: 0 }], confidence: 1 } as SourcedReceipt; },
  ...over,
} as ReceiptSource);
const now = new Date('2026-09-13T12:00:00Z');
async function db() { const { db } = makeTestDb(); await seedTaxonomy(db); return db; }

test('a receipt is stored once with its items, from the source it came from; a second sync skips it', async () => {
  const d = await db();
  const s = fakeSource();
  expect(await syncReceipts(d, { force: true, now, sources: [photoSource, s] })).toEqual({ lidl: { inserted: 1, skipped: 0 } });
  expect(await syncReceipts(d, { force: true, now, sources: [photoSource, s] })).toEqual({ lidl: { inserted: 0, skipped: 1 } });
  const [r] = await d.select().from(receipts);
  expect(r).toMatchObject({ source: 'lidl', externalId: 'r1', merchant: 'Lidl', store: 'Veghel', purchasedAt: '2026-09-12', totalCents: 3418, status: 'confirmed', checkNote: null });
  expect(await d.select().from(receiptItems)).toHaveLength(1);
  expect(await getSourceRow(d, 'lidl')).toMatchObject({ status: 'ok', lastSync: now.toISOString(), consecutiveFailures: 0 });
});

test('the receipt links to its bank debit when that is already there', async () => {
  const d = await db();
  const acc = await upsertAccount(d, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const { inserted } = await insertTransactions(d, [{ accountId: acc, bookingDate: '2026-09-12', amountCents: -3418, currency: 'EUR', descriptionRaw: 'BEA, Betaalpas LIDL 512 VEGHEL,PAS123', merchantKey: 'name:LIDL', displayName: 'Lidl', source: 'camt', dedupeHash: 'x', needsReview: 0, createdAt: 't' }]);
  await syncReceipts(d, { force: true, now, sources: [fakeSource()] });
  expect((await d.select().from(receipts))[0].transactionId).toBe(inserted[0]);
});

test('throttle: without force a source synced 1 h ago is skipped; the next list starts 3 days before the last sync', async () => {
  const d = await db();
  const since: Date[] = [];
  const s = fakeSource({ async listReceipts(x: Date) { since.push(x); return []; } });
  await syncReceipts(d, { force: true, now, sources: [s] });
  expect(since[0].toISOString().slice(0, 10)).toBe('2026-06-15'); // first sync: 90 days
  await syncReceipts(d, { force: false, now: new Date(now.getTime() + 3600_000), sources: [s] });
  expect(since).toHaveLength(1);
  await syncReceipts(d, { force: false, now: new Date(now.getTime() + 7 * 3600_000), sources: [s] });
  expect(since[1].toISOString().slice(0, 10)).toBe('2026-09-10');
});

test('a logged-out source is not asked; a failing one does not stop the next and never throws', async () => {
  const d = await db();
  const out = fakeSource({ id: 'ah' as never, async health() { return { loggedIn: false, lastSyncAt: null, lastError: null, consecutiveFailures: 0 }; }, async listReceipts() { throw new Error('asked'); } });
  const broken = fakeSource({ id: 'ah' as never, async listReceipts() { throw new Error('boom'); } });
  const ok = fakeSource();
  expect(await syncReceipts(d, { force: true, now, sources: [out, ok] })).toEqual({ lidl: { inserted: 1, skipped: 0 } });
  const r = await syncReceipts(d, { force: true, now, sources: [broken, ok] });
  expect(r.ah.error).toBe('boom');
  expect(r.lidl).toEqual({ inserted: 0, skipped: 1 });
  expect(await getSourceRow(d, 'ah')).toMatchObject({ status: 'error', lastError: 'boom', consecutiveFailures: 1 });
});

const failingAlerts = async (d: Awaited<ReturnType<typeof db>>, at: Date) => runRules(await buildAlertContext(d, at, { newTransactionIds: [] })).filter((a) => a.kind === 'receipt_source_failing');

test('three failures in a row raise receipt_source_failing for that streak; a success starts a new one', async () => {
  const d = await db();
  const broken = fakeSource({ async listReceipts() { throw new Error('boom'); } });
  for (let i = 0; i < 2; i++) await syncReceipts(d, { force: true, now, sources: [broken] });
  expect(await failingAlerts(d, now)).toHaveLength(0);
  await syncReceipts(d, { force: true, now, sources: [broken] });
  const [a] = await failingAlerts(d, now);
  expect(a.payload).toEqual({ source: 'Lidl Plus' });
  expect(a.route).toBe('/settings/sources/shops');
  for (let i = 0; i < 2; i++) await syncReceipts(d, { force: true, now, sources: [broken] });
  expect((await failingAlerts(d, now))[0].dedupeKey).toBe(a.dedupeKey); // same streak, same key
  await syncReceipts(d, { force: true, now: new Date(now.getTime() + 3600_000), sources: [fakeSource()] });
  expect(await failingAlerts(d, now)).toHaveLength(0);
  for (let i = 0; i < 3; i++) await syncReceipts(d, { force: true, now, sources: [broken] });
  expect((await failingAlerts(d, now))[0].dedupeKey).not.toBe(a.dedupeKey);
});

test('a refused login asks at once', async () => {
  const d = await db();
  await syncReceipts(d, { force: true, now, sources: [fakeSource({ async listReceipts() { throw new NotLoggedIn('lidl'); } })] });
  expect(await getSourceRow(d, 'lidl')).toMatchObject({ status: 'not_logged_in' });
  expect(await failingAlerts(d, now)).toHaveLength(1);
});

// Jumbo web: no hidden jumbo.com page this run (background task, web) skips that source quietly; the others still sync.
test('a source whose bridge is unavailable is skipped: no failure, no alert, no error row, the others sync', async () => {
  const d = await db();
  const jumbo = fakeSource({ id: 'jumbo', async listReceipts() { throw new SourceUnavailable(); } });
  const out = await syncReceipts(d, { force: true, now, sources: [jumbo, fakeSource()] });
  expect(out).toEqual({ lidl: { inserted: 1, skipped: 0 } });
  expect(await getSourceRow(d, 'jumbo')).toBeNull();
  expect(await failingAlerts(d, now)).toHaveLength(0);
});

// Shops repair Task 1: the store's own response is kept beside the parsed receipt, so a parsing problem can be read
// from the database.
test('a store receipt keeps the raw response it was parsed from', async () => {
  const d = await db();
  const s = fakeSource({ async getReceipt() { return { merchant: 'Lidl', store: 'Veghel', purchased_at: '2026-10-01', currency: 'EUR', total_cents: 199, confidence: 1, items: [{ name: 'Melk', qty: 1, unit: null, unit_price_cents: null, line_total_cents: 199, discount_cents: 0 }], raw: '<span>raw</span>' } as SourcedReceipt; } });
  await syncReceipts(d, { force: true, now, sources: [s] });
  const [r] = await d.select().from(receipts);
  expect(r.rawSource).toBe('<span>raw</span>');
  expect(JSON.parse(r.rawJson!).raw).toBeUndefined();
});

// Shops repair Task 5: a receipt whose lines do not add up to its total was misread; it is kept, for review.
test('a receipt whose lines do not add up to its total is recorded with the difference as a quiet note', async () => {
  const { db } = makeTestDb();
  const src = fakeSource({ async getReceipt() { return { merchant: 'Lidl', store: 'Veghel', purchased_at: '2026-09-12', currency: 'EUR', total_cents: 4993, confidence: 1, items: Array.from({ length: 49 }, () => ({ name: 'Kinder jurk', qty: 1, unit: null, unit_price_cents: null, line_total_cents: 699, discount_cents: 0 })) } as SourcedReceipt; } });
  await syncOneSource(db, src, new Date('2026-09-01'));
  const [row] = await db.select().from(receipts);
  expect([row.status, row.checkNote]).toEqual(['confirmed', expect.stringContaining('sum_mismatch')]);
});

// Deep review C11: a receipt stored without its lines (the app died in between) gets them on the next sync.
test('C11: a lineless stored receipt is completed, not skipped forever', async () => {
  const d = await db();
  const s = fakeSource();
  await syncReceipts(d, { force: true, now, sources: [s] });
  await d.delete(receiptItems);
  expect(await syncReceipts(d, { force: true, now, sources: [s] })).toEqual({ lidl: { inserted: 0, skipped: 0 } });
  expect(await d.select().from(receiptItems)).toHaveLength(1);
  expect(await d.select().from(receipts)).toHaveLength(1);
});
