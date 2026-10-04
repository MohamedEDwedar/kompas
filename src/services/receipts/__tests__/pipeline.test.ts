import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { upsertAccount, insertTransactions } from '@/data/repos/import';
import { receiptItems, receipts } from '@/data/schema';
import { ModelError, setTaskConfig } from '@/integrations/model';
import { ReceiptSchema } from '@/integrations/receipts/schema';
import raw from '../../../../tests/fixtures/receipts/01-synthetic/llm-response.json';
import { runReceiptPipeline, PipelineError, PipelineAborted } from '../ReceiptPipeline';

jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk') })); // no TypeSafe key: the model classifies (Task 4b)
const mockParse = jest.fn();
jest.mock('@/integrations/receipts/vision', () => ({ parseReceiptImages: (...a: unknown[]) => mockParse(...a) }));

const now = new Date('2026-09-13T12:00:00+02:00');
const images = [{ uri: 'file:///receipts/2026/a.jpg', path: 'receipts/2026/a.jpg', width: 1200, height: 1600 }];
const lidl = ReceiptSchema.parse(raw);
const items = [
  { name_norm: 'halfvolle melk', product_canonical: 'halfvolle melk', subcategory: 'Zuivel & eieren', confidence: 0.95 },
  { name_norm: 'bananen', product_canonical: 'banaan', subcategory: 'Fruit', confidence: 0.95 },
  { name_norm: 'chips paprika', product_canonical: 'paprika chips', subcategory: 'Snacks & zoet', confidence: 0.95 },
];
const reply = (rows: object[]) => (async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(rows) } }] }) })) as unknown as typeof fetch;

async function setup(opts: { classifier?: boolean } = {}) {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  if (opts.classifier !== false) await setTaskConfig(db, 'itemKinds', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const tx = (h: string, bookingDate: string, amountCents: number, merchantKey: string) => ({ accountId, bookingDate, amountCents, currency: 'EUR', descriptionRaw: merchantKey, merchantKey, displayName: 'Lidl', source: 'camt' as const, dedupeHash: h, needsReview: 0, createdAt: 't' });
  const { inserted } = await insertTransactions(db, [tx('a', '2026-09-12', -999, 'name:JUMBO'), tx('b', '2026-09-12', -1047, 'name:LIDL')]);
  return { db, lidlTx: inserted[1] };
}

beforeEach(() => mockParse.mockReset());

test('happy path: parsed, items classified, linked to the Lidl debit with confidence 1', async () => {
  const { db, lidlTx } = await setup();
  mockParse.mockResolvedValueOnce(lidl);
  const steps: string[] = [];
  const r = await runReceiptPipeline(db, images, now, (s) => steps.push(s), { fetchImpl: reply(items) });
  expect(steps).toEqual(['reading', 'classifying', 'linking']);
  expect(r).toEqual({ receiptId: expect.any(Number), transactionId: lidlTx });
  const [rc] = await db.select().from(receipts);
  expect([rc.source, rc.merchant, rc.store, rc.purchasedAt, rc.totalCents, rc.imagePath, rc.matchConfidence]).toEqual(['photo', 'Lidl', 'Veghel', '2026-09-12', 1047, images[0].uri, 1]);
  const rows = await db.select().from(receiptItems).orderBy(receiptItems.id);
  expect(rows.map((i) => [i.name, i.canonicalName, i.lineTotalCents])).toEqual([
    ['HV MELK 2L', 'halfvolle melk', 229], ['BANANEN', 'banaan', 210], ['3 x CHIPS PAPRIKA', 'paprika chips', 687], ['Lidl Plus korting', null, -79],
  ]);
  expect(rows[3].itemKind).toBe('other'); // the discount line is never sent to the model
  expect(mockParse).toHaveBeenCalledWith(db, [images[0].uri], expect.anything());
});

test('a sum that does not add up is re-read once with the hint, then recorded with a note', async () => {
  const { db } = await setup({ classifier: false });
  const off = { ...lidl, total_cents: 2000 };
  mockParse.mockResolvedValueOnce(off).mockResolvedValueOnce(off);
  const r = await runReceiptPipeline(db, images, now, () => {});
  expect(mockParse).toHaveBeenCalledTimes(2);
  expect(mockParse.mock.calls[1][2].retryHint).toMatch(/sum to 10,47 but the total is 20,00/);
  expect(await db.select({ s: receipts.status, n: receipts.checkNote }).from(receipts)).toEqual([{ s: 'confirmed', n: JSON.stringify({ reason: 'sum_mismatch', diffCents: 953 }) }]);
  expect(r.transactionId).toBeNull();
});

test('vision unavailable → PipelineError at reading, nothing inserted', async () => {
  const { db } = await setup();
  mockParse.mockRejectedValueOnce(new ModelError('not-configured', 'receiptVision'));
  const e = await runReceiptPipeline(db, images, now, () => {}).catch((x) => x);
  expect(e).toBeInstanceOf(PipelineError);
  expect(e.step).toBe('reading');
  expect(await db.select().from(receipts)).toEqual([]);
});

test('classifier unavailable → receipt saved, items unclassified, still linked', async () => {
  const { db, lidlTx } = await setup({ classifier: false });
  mockParse.mockResolvedValueOnce(lidl);
  const r = await runReceiptPipeline(db, images, now, () => {});
  expect(r.transactionId).toBe(lidlTx);
  const rows = await db.select().from(receiptItems);
  expect(rows.filter((i) => i.subcategoryId == null)).toHaveLength(3);
});

test('no date on the receipt: stored under today', async () => {
  const { db } = await setup({ classifier: false });
  mockParse.mockResolvedValueOnce({ ...lidl, purchased_at: null });
  await runReceiptPipeline(db, images, now, () => {});
  expect((await db.select().from(receipts))[0].purchasedAt).toBe('2026-09-13');
});

// U5: a scan cancelled while the model reads it must not leave a receipt behind.
test('a cancelled scan stores nothing, even when the model answers afterwards', async () => {
  const { db } = await setup();
  const ctl = new AbortController();
  mockParse.mockImplementationOnce(async () => { ctl.abort(); return lidl; });
  const e = await runReceiptPipeline(db, images, now, () => {}, { signal: ctl.signal }).catch((x) => x);
  expect(e).toBeInstanceOf(PipelineAborted);
  expect(await db.select().from(receipts)).toEqual([]);
});
