import { readFileSync } from 'fs';
import { join } from 'path';
import { eq } from 'drizzle-orm';
import { setTaskConfig } from '@/integrations/model';
import { normaliseLidl } from '@/integrations/receipts/providers/lidl/normalise';
import type { ReceiptSource } from '@/integrations/receipts/source';
import { receiptItems, receipts } from '@/data/schema';
import { CYCLE, TODAY, storeDb } from '@/test-utils/storeFixture';
import { listStores, storeDetail } from '@/services/stores/queries';
import { syncReceipts } from '../syncReceipts';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk') }));
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n).fill(7), CryptoDigestAlgorithm: { SHA256: 'SHA-256' }, CryptoEncoding: { BASE64: 'base64' }, digestStringAsync: async () => '' }));

// Final review I2: the real Lidl 4993 print through sync, classify, translate, the store list and the store page.
const html = readFileSync(join(__dirname, '../../../../tests/fixtures/lidl/lidl-4993.html'), 'utf8');
const now = new Date('2026-10-03T12:00:00');
const chat = (content: unknown) => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(content) } }] }) });
const lidlSource = (): ReceiptSource => ({
  id: 'lidl', displayName: 'Lidl Plus', auth: 'webview_oauth', merchantAliases: ['lidl'],
  async login() {}, async logout() {},
  async health() { return { loggedIn: true, lastSyncAt: null, lastError: null, consecutiveFailures: 0 }; },
  async listReceipts() { return [{ externalId: 'r4993', purchasedAt: '2026-10-03', totalCents: 4993 }]; },
  async getReceipt() { return { ...normaliseLidl({ id: 'r4993', date: '2026-10-03', totalAmount: 49.93, htmlPrintedReceipt: html }), raw: html } as never; },
} as ReceiptSource);

const realFetch = global.fetch;
afterEach(() => { global.fetch = realFetch; });

test('real Lidl print: one parsed receipt, linked to its bank row, counted once, with the product names read back', async () => {
  const s = await storeDb();
  const { db, bank, rule } = s;
  await rule('name:LIDL', 'Lidl', 'boodschappen');
  await bank('name:LIDL', '2026-10-03', -4993);
  await setTaskConfig(db, 'itemKinds', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  global.fetch = jest.fn(async (_u: unknown, init: any) => {
    const m = JSON.parse(init.body).messages;
    if (String(m[0].content).includes('translate Dutch grocery')) {
      const { PRODUCTS } = JSON.parse(m[1].content.split('\n')[0]);
      return chat(PRODUCTS.map((p: { id: number; canonical: string }) => ({ id: p.id, name_en: p.canonical === 'kinder jurk' ? 'Kids dress' : `EN ${p.canonical}`, name_ar: 'x' })));
    }
    const { items } = JSON.parse(m[1].content.split('\n')[0]);
    return chat(items.map((i: { name_norm: string }) => ({ name_norm: i.name_norm, product_canonical: i.name_norm, subcategory: 'Non-food', unit: 'pc', quantity: null, confidence: 0.9 })));
  }) as never;

  expect(await syncReceipts(db, { force: true, now, sources: [lidlSource()] })).toEqual({ lidl: { inserted: 1, skipped: 0 } });

  const [r] = await db.select().from(receipts);
  expect(r).toMatchObject({ status: 'confirmed', rawSource: html, totalCents: 4993 });
  expect(r.transactionId).not.toBeNull();
  expect(await db.select().from(receiptItems).where(eq(receiptItems.receiptId, r.id))).toHaveLength(7);

  const lidl = (await listStores(db, { cycle: { start: '2026-09-24', end: '2026-10-23' }, sort: 'spend', query: '', today: '2026-10-03' })).filter((x) => x.key === 'name:LIDL');
  expect(lidl).toHaveLength(1);
  expect(lidl[0]).toMatchObject({ allCents: 4993, allCount: 1, cycleCents: 4993 });

  const d = await storeDetail(db, 'name:LIDL', { cycle: CYCLE, today: TODAY, period: { from: '2026-10-01', to: '2026-10-31' } });
  expect(d!.topItems[0]).toMatchObject({ name: 'Kinder jurk', count: 2, cents: 1398, nameEn: 'Kids dress' });
  const june = await storeDetail(db, 'name:LIDL', { cycle: CYCLE, today: TODAY, period: { from: '2026-06-01', to: '2026-06-30' } });
  expect(june!.topItems).toEqual([]);
});
