import { makeTestDb } from '@/data/__tests__/testDb';
import { DEMO_PLAN } from '@/data/demo/afford';
import { seedDemo } from '@/data/demo/seed';
import { demoSharedWishlist } from '@/data/demo/shared';
import { demoNow } from '@/data/demo/states';
import { listGoals } from '@/data/repos/goals';
import { listWishlist } from '@/data/repos/wishlist';
import { buildWishlist } from '../useWishlist';

// Phase 6b Task 5: bought and dropped wishes leave the list; a row carries what WishDecide shows.
test('only parked wishes are listed and counted, each with its decide props', () => {
  const base = { categoryKey: 'kleding', createdAt: '2026-09-06T08:00:00.000Z', fitsOn: null, yourCents: null, goalId: null as number | null };
  const m = buildWishlist({ now: new Date('2026-09-13T12:00:00+02:00'), lang: 'nl', wishlist: [
    { id: 1, label: 'Sneakers', amountCents: 8000, decideAfter: '2026-09-13', status: 'parked', ...base },
    { id: 2, label: 'Jas', amountCents: 9000, decideAfter: '2026-09-10', status: 'bought', ...base },
    { id: 3, label: 'Lamp', amountCents: 4000, decideAfter: '2026-09-20', status: 'parked', ...base, categoryKey: null, yourCents: 1500, goalId: 9 },
  ] });
  expect(m.meta).toBe('€ 120 in wensen');
  expect(m.items.map((i) => [i.id, i.decide])).toEqual([
    [1, { wishId: 1, label: 'Sneakers', amountCents: 8000, yourCents: null, goalId: null, categoryKey: 'kleding', createdAt: '2026-09-06T08:00:00.000Z' }],
    [3, { wishId: 3, label: 'Lamp', amountCents: 4000, yourCents: 1500, goalId: 9, categoryKey: null, createdAt: '2026-09-06T08:00:00.000Z' }],
  ]);
});

// The demo's wishes go through the database as the owner's do, and their plan is the one the demo's answers go by.
test('the demo state "saving": a wish with a saving plan and one without', async () => {
  const { db } = makeTestDb();
  await seedDemo(db, 'saving');
  const m = buildWishlist({ now: demoNow('saving'), lang: 'en', wishlist: await listWishlist(db) });
  expect([m.meta, m.items.map((i) => [i.label, i.amountCents, i.decide.goalId])]).toEqual(['€7,000 in wishes', [['Weekend in Rome', 200000, DEMO_PLAN.id], ['Used car', 500000, null]]]);
  expect((await listGoals(db)).find((g) => g.plan)).toMatchObject({ id: DEMO_PLAN.id, label: DEMO_PLAN.label, plan: { startsOn: DEMO_PLAN.startsOn, deadline: DEMO_PLAN.deadline, monthlyCents: DEMO_PLAN.monthlyCents, targetCents: DEMO_PLAN.targetCents } });
});

test('the shared frame: the same rows for the live answer', () => {
  expect(demoSharedWishlist('en').items.map((i) => [i.label, i.decide.amountCents, i.decide.goalId, i.decide.yourCents, !!i.marker, !!i.priv])).toEqual([
    ['Sneakers', 8000, null, null, true, false], ['Headphones', 24900, null, null, true, false], ['Cadeau voor opa', 3500, null, null, false, true],
  ]);
});
