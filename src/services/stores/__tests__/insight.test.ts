import { eq } from 'drizzle-orm';
import { llmCalls, receiptItems, receipts } from '@/data/schema';
import { CYCLE, TODAY, storeDb } from '@/test-utils/storeFixture';
import { storeInsight, storeInsightInput } from '../insight';
import { storeDetail } from '../queries';

jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: jest.fn(async () => null) }));

// Winkels Task 6 (stores spec §2.5.3): one sentence from the owner's model comparing this period with the store's own
// average, from the store's aggregates only; numbers checked; cached per store, cycle, language and data.
const O = { cycle: CYCLE, today: TODAY };

async function shop() {
  const s = await storeDb();
  await s.rule('name:ALBERT HEIJN', 'Albert Heijn', 'boodschappen');
  await s.bank('name:ALBERT HEIJN', '2026-09-12', -6742, { descriptionRaw: 'BEA, Betaalpas   ALBERT HEIJN 1427,PAS311 NR:X, IBAN NL00ABNA0000001234' });
  await s.bank('name:ALBERT HEIJN', '2026-07-02', -3000);
  const tx = await s.bank('name:ALBERT HEIJN', '2026-09-15', -1200);
  const rid = await s.receipt('Albert Heijn', '2026-09-15', 1200, { source: 'ah', tx });
  await s.db.insert(receiptItems).values([
    { receiptId: rid, name: 'Doritos nacho cheese', lineTotalCents: 900, itemKind: 'snack' },
    { receiptId: rid, name: 'Halfvolle melk', lineTotalCents: 300, itemKind: 'fresh' },
  ]);
  return s;
}

test('the input is the store\'s aggregates only: this period, the monthly average and the top item kinds', async () => {
  const { db } = await shop();
  const input = (await storeInsightInput(db, 'name:ALBERT HEIJN', O))!;
  expect(input).toEqual({
    store: 'Albert Heijn', cycle_start: CYCLE.start, cycle_end: CYCLE.end,
    this_period_cents: 7942, monthly_average_cents: Math.round((7942 + 3000) / 12), difference_cents: 7942 - Math.round((7942 + 3000) / 12),
    item_kinds_this_period: [{ kind: 'snack', cents: 900 }, { kind: 'fresh', cents: 300 }],
  });
  const wire = JSON.stringify(input);
  expect(wire).not.toMatch(/BEA|NL\d\d[A-Z]{4}|Doritos|melk|PAS311/i);
  void receipts;
});

test('asked once per store, cycle, language and data; the cached answer is reused', async () => {
  const { db, bank } = await shop();
  const seen: string[] = [];
  const llm = async (sys: string, user: string) => { seen.push(sys + user); return 'Je gaf deze periode € 79,42 uit bij Albert Heijn, vooral aan snacks.'; };
  const first = await storeInsight(db, 'name:ALBERT HEIJN', 'nl', O, llm);
  expect(first).toBe('Je gaf deze periode € 79,42 uit bij Albert Heijn, vooral aan snacks.');
  expect(await storeInsight(db, 'name:ALBERT HEIJN', 'nl', O, llm)).toBe(first);
  expect(seen).toHaveLength(1);
  expect(seen[0]).toContain('Dutch');
  await storeInsight(db, 'name:ALBERT HEIJN', 'en', O, async () => 'You spent € 79,42 at Albert Heijn this period.');
  await bank('name:ALBERT HEIJN', '2026-09-18', -500); // new data
  await storeInsight(db, 'name:ALBERT HEIJN', 'nl', O, llm);
  expect(seen).toHaveLength(2);
});

test('an invented amount, a second sentence or a long line is discarded', async () => {
  const { db } = await shop();
  expect(await storeInsight(db, 'name:ALBERT HEIJN', 'nl', O, async () => 'Je gaf € 123,45 meer uit dan gemiddeld.')).toBeNull();
  const { db: db2 } = await shop();
  expect(await storeInsight(db2, 'name:ALBERT HEIJN', 'nl', O, async () => 'Je gaf € 79,42 uit. Dat is veel.')).toBeNull();
  const { db: db3 } = await shop();
  expect(await storeInsight(db3, 'name:ALBERT HEIJN', 'nl', O, async () => `Je gaf € 79,42 uit ${'bij deze winkel '.repeat(10)}.`)).toBeNull();
});

test('no model: no line, and nothing is sent', async () => {
  const { db } = await shop();
  expect(await storeInsight(db, 'name:ALBERT HEIJN', 'nl', O)).toBeNull();
  expect(await db.select().from(llmCalls)).toEqual([]);
  expect(await storeInsight(db, 'name:NEVER SEEN', 'nl', O, async () => 'x')).toBeNull();
});

test('the item kinds and the most bought amounts are what the lines cost, discounts off', async () => {
  const { db } = await shop();
  await db.update(receiptItems).set({ discountCents: 300 }).where(eq(receiptItems.name, 'Halfvolle melk'));
  await db.update(receiptItems).set({ discountCents: 100 }).where(eq(receiptItems.name, 'Doritos nacho cheese'));
  expect((await storeInsightInput(db, 'name:ALBERT HEIJN', O))!.item_kinds_this_period).toEqual([{ kind: 'snack', cents: 800 }]);
  // A free line was still bought: it keeps its place in the list, at 0.
  expect((await storeDetail(db, 'name:ALBERT HEIJN', O))!.topItems.map((x) => [x.name, x.count, x.cents])).toEqual([['Doritos nacho cheese', 1, 800], ['Halfvolle melk', 1, 0]]);
});
