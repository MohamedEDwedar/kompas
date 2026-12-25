import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { calendarEvents, commitments } from '@/data/schema';
import { categoryIdByKey } from '@/data/repos/categories';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { runTool, type ToolCtx } from '../tools';
import '../tools/read';

// Clarity C6: yearly and quarterly bills are fixed costs, so get_calendar reads them there; incomes and reminders stay calendar events.
async function calendar(months: number) {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const categoryId = (await categoryIdByKey(db, CATEGORY_KEY.other))!;
  const cost = (label: string, over: Partial<typeof commitments.$inferInsert>) => ({ label, amountCents: 9500, cadence: 'yearly' as const, dueDay: 5, dueMonth: 10, categoryId, confirmed: 1, active: 1, ...over });
  await db.insert(commitments).values([
    cost('Water board', { amountCents: 21200 }),
    cost('Council', { cadence: 'quarterly', dueDay: 31, dueMonth: 3 }), // March, June, September, December
    cost('Rent', { cadence: 'monthly', dueMonth: null }),
    cost('No month', { dueMonth: null }),
    cost('Ended', { endDate: '2026-10-01' }),
    cost('Amount unknown', { amountCents: 0, amountUnknown: 1, dueMonth: 11, dueDay: 1 }),
    cost('No longer active', { active: 0 }),
    cost('Next summer', { dueMonth: 7 }),
  ]);
  await db.insert(calendarEvents).values([{ label: '13th month', month: 12, kind: 'income', typicalAmountCents: null }, { label: 'Tax return', month: 3, kind: 'admin' }]);
  const ctx: ToolCtx = { db, now: new Date('2026-09-13T12:00:00+02:00'), payday: 24, lang: 'en' };
  const r = await runTool('get_calendar', JSON.stringify({ months }), ctx);
  if (!r.ok) throw new Error(r.error);
  return JSON.parse(r.json).events;
}

test('get_calendar lists yearly costs in their month and a quarterly one in each of its months, by date, beside the events', async () => {
  expect(await calendar(4)).toEqual([
    { label: 'Council', month: 9, day: 30, kind: 'cost', amount_cents: 9500 },
    { label: 'Water board', month: 10, day: 5, kind: 'cost', amount_cents: 21200 },
    { label: 'Amount unknown', month: 11, day: 1, kind: 'cost', amount_cents: null },
    { label: '13th month', month: 12, day: null, kind: 'income', amount_cents: null },
    { label: 'Council', month: 12, day: 31, kind: 'cost', amount_cents: 9500 },
  ]);
});

test('twelve months hold each yearly cost once, and the current month whole', async () => {
  const labels = (await calendar(12)).map((e: { label: string }) => e.label);
  expect(labels).toEqual(['Council', 'Water board', 'Amount unknown', '13th month', 'Council', 'Tax return', 'Council', 'Council', 'Next summer']);
  expect((await calendar(1)).map((e: { label: string }) => e.label)).toEqual(['Council']);
});
