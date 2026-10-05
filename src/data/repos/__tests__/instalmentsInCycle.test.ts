import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { categories, transactions } from '@/data/schema';
import { cycleFor } from '@/engine/cycle';
import { upsertAccount } from '../import';
import { addPurchase } from '../liabilities';
import { loadCycleInputs } from '../engineInputs';
import { loadCycleInputsMany } from '../cycleBatch';

const cycle = cycleFor(24, new Date('2026-09-13T12:00:00+02:00')); // 24 Aug – 23 Sep

async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const accountId = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const kleding = (await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'kleding')))[0].id;
  return { db, accountId, kleding };
}

test('a pay-later purchase counts through its instalments, not also as spend; other variable spend still counts', async () => {
  const { db, accountId, kleding } = await setup();
  await db.insert(transactions).values({ accountId, bookingDate: '2026-09-02', amountCents: -5000, descriptionRaw: 'Zara', merchantKey: 'name:ZARA', categoryId: kleding, categorySource: 'manual', source: 'camt', dedupeHash: 'z1', createdAt: 'now' });
  await addPurchase(db, { provider: 'klarna', merchant: 'Coolblue', amountCents: 20000, plan: 'in_3', categoryId: kleding, firstDue: '2026-09-11', date: '2026-09-11' });
  const one = await loadCycleInputs(db, cycle);
  expect(one.variableSpentCents).toBe(5000);                                    // the Coolblue spend row is not counted twice
  expect(one.instalments).toEqual([{ label: 'Klarna · Coolblue', date: '2026-09-11', amountCents: 6667 }]); // the 11 Oct and 10 Nov parts fall in later cycles
  const [many] = await loadCycleInputsMany(db, [cycle]);
  expect(many.variableSpentCents).toBe(one.variableSpentCents);
  expect(many.instalments).toEqual(one.instalments);
});

test('the next cycle holds the next instalment, and the Coolblue spend row is still not variable spend there', async () => {
  const { db, kleding } = await setup();
  await addPurchase(db, { provider: 'klarna', merchant: 'Coolblue', amountCents: 20000, plan: 'in_3', categoryId: kleding, firstDue: '2026-09-11', date: '2026-09-11' });
  const next = cycleFor(24, new Date('2026-10-05T12:00:00+02:00')); // 24 Sep – 23 Oct
  const inputs = await loadCycleInputs(db, next);
  expect(inputs.instalments.map((i) => [i.date, i.amountCents])).toEqual([['2026-10-11', 6667]]);
  expect(inputs.variableSpentCents).toBe(0);
});
