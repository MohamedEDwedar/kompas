import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedDemo } from '@/data/demo/seed';
import { budgets, categories, commitments, goals } from '@/data/schema';
import { planTotals } from '@/data/repos/plan';
import { setMonthlySavings } from '@/data/repos/planWrite';
import { saveWhatIf } from '../useWhatIf';

// Phase 8 Task 10: "Maak dit mijn plan" writes the slider limits and the monthly savings; Today and the plan follow.
const setup = async () => { const { db } = makeTestDb(); await seedDemo(db, null); return db; };
const limit = async (db: Awaited<ReturnType<typeof setup>>, key: string) => {
  const [c] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, key));
  return (await db.select().from(budgets).where(eq(budgets.categoryId, c.id)))[0]?.limitCents;
};

test('setMonthlySavings makes the goals\' monthly total the given amount, through the Buffer', async () => {
  const db = await setup();
  const before = await planTotals(db);
  await setMonthlySavings(db, before.savingsMonthlyCents + 5000);
  const after = await planTotals(db);
  expect(after.savingsMonthlyCents).toBe(before.savingsMonthlyCents + 5000);
  expect(after.buffer!.monthlyCents).toBe(before.buffer!.monthlyCents + 5000);
  await setMonthlySavings(db, 0);
  expect((await planTotals(db)).savingsMonthlyCents).toBe(before.savingsMonthlyCents - before.buffer!.monthlyCents); // the Buffer can go to 0, other goals stay
});

test('setMonthlySavings without a Buffer creates none and changes nothing', async () => {
  const db = await setup();
  await db.update(goals).set({ isBuffer: 0 });
  const before = await db.select().from(goals);
  await setMonthlySavings(db, 99900);
  expect(await db.select().from(goals)).toEqual(before);
});

test('saveWhatIf writes the three slider limits and the savings; fixed costs switched off stay', async () => {
  const db = await setup();
  const active = (await db.select().from(commitments)).filter((c) => c.active).length;
  await saveWhatIf(db, { uitetenCents: 7000, kledingCents: 10000, bezorgdCents: 4000, saveCents: 30000 });
  expect([await limit(db, 'uiteten'), await limit(db, 'kleding'), await limit(db, 'bezorgd')]).toEqual([7000, 10000, 4000]);
  expect((await planTotals(db)).savingsMonthlyCents).toBe(30000);
  expect((await db.select().from(commitments)).filter((c) => c.active).length).toBe(active);
});
