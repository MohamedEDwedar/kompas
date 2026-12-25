import { eq } from 'drizzle-orm';
import { categoryTotals } from '@/data/repos/money';
import { setSetting } from '@/data/repos/settings';
import { budgets, categories, commitments } from '@/data/schema';
import type { ResolvedPeriod } from '@/engine/period';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { setShared } from '@/sharing/shareTarget';
import { bankRow, on, syncBoth, twoPhones, type Phone } from '@/sharing/testHelpers';
import { registry, runTool } from '../tools';
import '../tools/read';

jest.mock('@/integrations/secrets/registry', () => { const m = (() => ({
  getSecret: async (k: string) => require('@/sharing/testHelpers').phoneStore().get(k) ?? null,
  setSecret: async (k: string, v: string) => { require('@/sharing/testHelpers').phoneStore().set(k, v); },
  deleteSecret: async (k: string) => { require('@/sharing/testHelpers').phoneStore().delete(k); },
}))(); return { secretStore: () => ({ get: m.getSecret, set: m.setSecret, delete: m.deleteSecret }) }; });

// Clarity C8, fix round 3 (G-3): one question has one answer. What a page shows at your share, the Assistant's tools give at your share; whole amounts are called whole.
const at = (d: string) => new Date(`${d}T10:00:00Z`), NOW = at('2026-10-20');
beforeEach(() => { jest.useFakeTimers({ now: NOW, doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] }); });
afterEach(() => { jest.useRealTimers(); });
const { groceries, housing } = CATEGORY_KEY;
const PERIOD = { start: '2026-09-24', end: '2026-10-23', days: 30 };

/** In the period before I spent 60 on groceries. In this one 100 that is shared and 40 of my own, and the rent of 990, which is shared too; Sara 30 of her own. */
async function shop() {
  const t = await twoPhones();
  for (const p of [t.a, t.b]) await setSetting(p.db, 'payday', 24);
  await bankRow(t.a, { day: '2026-09-01', cents: -6000, category: groceries });
  await bankRow(t.a, { day: '2026-10-01', cents: -4000, category: groceries });
  await bankRow(t.b, { day: '2026-10-01', cents: -3000, category: groceries });
  const id = await bankRow(t.a, { day: '2026-10-10', cents: -10000, category: groceries });
  const categoryId = (await t.a.db.select().from(categories).where(eq(categories.key, housing)))[0].id;
  const [rent] = await t.a.db.insert(commitments).values({ label: 'Rent', amountCents: 99000, cadence: 'monthly', dueDay: 1, categoryId, confirmed: 1, active: 1 }).returning({ id: commitments.id });
  await bankRow(t.a, { day: '2026-10-01', cents: -99000, category: housing, commitmentId: rent.id });
  await on(t.a, () => setShared(t.a.db, { kind: 'commitment', id: rent.id }, true, {}, at('2026-09-25')));
  await on(t.a, () => setShared(t.a.db, { kind: 'transaction', id }, true, {}, at('2026-10-10')));
  await syncBoth(t.a, t.b, t.carrier, at('2026-10-10'));
  return t;
}
const call = async (p: Phone, name: string, args: object = {}) => {
  const r = await on(p, () => runTool(name, JSON.stringify(args), { db: p.db, now: NOW, payday: 24, lang: 'nl' }));
  if (!r.ok) throw new Error(`${name}: ${r.error}`);
  return JSON.parse(r.json);
};
const row = (rows: { key: string }[], key: string) => rows.find((r) => r.key === key);

test('groceries of 100, shared: every tool says 90 for me and 80 for Sara, as the pages do', async () => {
  const t = await shop();
  for (const [p, now, before] of [[t.a, 9000, 6000], [t.b, 8000, 0]] as const) {
    const page = (await on(p, () => categoryTotals(p.db, { window: PERIOD, compare: PERIOD } as ResolvedPeriod)));
    expect(page.find((c) => c.key === groceries)?.cents).toBe(now);
    expect((await call(p, 'get_category_history', { category: groceries, cycles: 2 })).series).toEqual([{ cycle_start: '2026-08-24', total_cents: before }, { cycle_start: '2026-09-24', total_cents: now }]);
    const { rows } = await call(p, 'get_ranked');
    expect(row(rows, groceries)).toMatchObject({ total_cents: now, prev_total_cents: before, delta_prev_cents: now - before });
    expect(row(rows, housing)).toMatchObject({ total_cents: 49500 }); // my half of the rent, and hers
    expect(rows.map((r: { key: string; total_cents: number }) => [r.key, r.total_cents]).sort()).toEqual(page.map((c) => [c.key, c.cents]).sort());
    expect(row((await call(p, 'compare_cycles')).rows, groceries)).toMatchObject({ a_cents: now, b_cents: before, delta_cents: now - before });
  }
});

test('with a budget the history is the budget\'s own, as on the category\'s page', async () => {
  const t = await shop();
  const categoryId = (await t.a.db.select().from(categories).where(eq(categories.key, groceries)))[0].id;
  await t.a.db.insert(budgets).values({ categoryId, limitCents: 50000, createdAt: 't' });
  expect((await call(t.a, 'get_category_history', { category: groceries, cycles: 1 })).series).toEqual([{ cycle_start: '2026-09-24', total_cents: 9000 }]);
  expect((await call(t.a, 'get_reference_budgets')).rows).toMatchObject([{ spent_cents: 9000 }]);
});

test('a fixed cost says what it is and what your share of it is; one that nobody shares has no share', async () => {
  const t = await shop();
  await t.a.db.insert(commitments).values({ label: 'Gym', amountCents: 2500, cadence: 'monthly', dueDay: 1, categoryId: 1, confirmed: 1, active: 1 });
  const mine = Object.fromEntries((await call(t.a, 'get_commitments')).commitments.map((c: { label: string }) => [c.label, c]));
  expect(mine.Rent).toMatchObject({ amount_cents: 99000, your_share_cents: 49500 });
  expect(mine.Gym).not.toHaveProperty('your_share_cents');
  expect((await call(t.b, 'get_commitments')).commitments).toMatchObject([{ label: 'Rent', amount_cents: 99000, your_share_cents: 49500 }]);
});

test('below a category amounts are whole, and the tools say so', async () => {
  for (const name of ['query_transactions', 'get_receipt_items', 'get_grocery_breakdown', 'get_spend_tree', 'get_ranked', 'compare_cycles', 'get_movers', 'get_patterns', 'get_leaks', 'get_receipt_coverage', 'store_spend']) {
    expect([name, registry.get(name)!.description]).toEqual([name, expect.stringMatching(/whole amounts, also of what is shared/i)]);
  }
});
