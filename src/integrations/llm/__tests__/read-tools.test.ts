import { makeTestDb } from '@/data/__tests__/testDb';
import { seedDemo } from '@/data/demo/seed';
import { DEMO_NOW } from '@/lib/clock';
import { registry, runTool, type ToolCtx } from '../tools';
import '../tools/read';

// Phase 8 Task 2 (phone spec §13.3, build spec §27.7): the read-only tools, against the seeded demo database.
const { db } = makeTestDb();
const ctx: ToolCtx = { db, now: DEMO_NOW, payday: 24, lang: 'nl' };
beforeAll(() => seedDemo(db, null));
const call = async (name: string, args: object = {}) => {
  const r = await runTool(name, JSON.stringify(args), ctx);
  if (!r.ok) throw new Error(`${name}: ${r.error}`);
  return JSON.parse(r.json);
};

// The figure the real Today shows for this data (useToday's engine path). The demo's own hero (€ 412,30) comes from
// the fixture's fixed-cost total, not the engine, so it is not the number to match here.
test('get_cycle_summary returns the hero figure, the cycle and the pace per category', async () => {
  const j = await call('get_cycle_summary');
  expect(j).toMatchObject({ safe_cents: 61896, income_expected_cents: 330000, variable_spent_cents: 64270, days_left: 11, cycle: { start: '2026-08-24', end: '2026-09-23' } });
  expect(j.pace.find((p: { category: string }) => p.category === 'boodschappen')).toEqual(expect.objectContaining({ spent_cents: expect.any(Number), limit_cents: expect.any(Number), status: expect.stringMatching(/fine|tight|over/) }));
  expect((await call('get_cycle_summary', { cycle_offset: -1 })).cycle.start).toBe('2026-07-24');
});

test('query_transactions honours limit, category and amount filters and never leaks descriptions or IBANs', async () => {
  const j = await call('query_transactions', { from: '2026-08-24', to: '2026-09-13', limit: 3 });
  expect(j.rows).toHaveLength(3);
  expect(Object.keys(j.rows[0]).sort()).toEqual(['amount_cents', 'category', 'date', 'has_receipt', 'merchant', 'needs_review']);
  expect(JSON.stringify(j)).not.toMatch(/BEA|NL\d\d[A-Z]{4}/);
  const groceries = await call('query_transactions', { from: '2026-08-24', to: '2026-09-13', category: 'boodschappen' });
  expect(groceries.rows.length).toBeGreaterThan(0);
  expect(groceries.rows.every((r: { category: string }) => r.category === 'boodschappen')).toBe(true);
  const big = await call('query_transactions', { from: '2026-08-24', to: '2026-09-13', min_cents: 50000 });
  expect(big.rows.every((r: { amount_cents: number }) => Math.abs(r.amount_cents) >= 50000)).toBe(true);
});

test('an unknown category is a clear error, not an empty answer', async () => {
  const r = await runTool('query_transactions', '{"from":"2026-08-24","to":"2026-09-13","category":"nope"}', ctx);
  expect(r).toEqual({ ok: false, error: expect.stringContaining('unknown category nope') });
});

test('get_grocery_breakdown answers "snacks last month" per cycle, newest first', async () => {
  const j = await call('get_grocery_breakdown', { cycles: 2 });
  expect(j.cycles.map((c: { cycle_start: string }) => c.cycle_start)).toEqual(['2026-08-24', '2026-07-24']);
  expect(j.cycles[0].by_kind.find((k: { kind: string }) => k.kind === 'snack').total_cents).toBeGreaterThan(0);
  expect(j.cycles[0].with_receipt_pct).toBeGreaterThanOrEqual(0);
});

test('check_purchase gives the verdict the Check sheet gives', async () => {
  expect(await call('check_purchase', { amount_cents: 2000 })).toEqual(expect.objectContaining({ word: 'fits' }));
  expect(await call('check_purchase', { amount_cents: 500000 })).toEqual(expect.objectContaining({ word: 'notNow' }));
});

test('get_upcoming lists what is still due, soonest first, and the balance after it', async () => {
  const j = await call('get_upcoming', { days: 30 });
  const dates = j.items.map((i: { date: string }) => i.date);
  expect(dates).toEqual([...dates].sort());
  expect(j.items.every((i: { kind: string }) => ['commitment', 'provision', 'calendar'].includes(i.kind))).toBe(true);
  expect(typeof j.balance_after_cents).toBe('number');
});

test('every read tool answers on the demo data, with as_of and a cycle, and passes minimisation', async () => {
  const any = { from: '2026-08-24', to: '2026-09-13', category: 'boodschappen', amount_cents: 1000, key: 'snacks-zoet', level: 'subcategory' };
  const reads = [...registry.values()].filter((d) => !d.write);
  expect(reads.length).toBeGreaterThanOrEqual(20);
  for (const def of reads) {
    const r = await runTool(def.name, JSON.stringify(def.input.parse(any)), ctx);
    expect({ name: def.name, ok: r.ok, err: r.ok ? null : r.error }).toEqual({ name: def.name, ok: true, err: null });
    if (r.ok) expect(JSON.parse(r.json)).toEqual(expect.objectContaining({ as_of: DEMO_NOW.toISOString(), cycle: expect.any(Object) }));
  }
});

test('every read tool describes itself with units and limits', () => {
  for (const def of registry.values()) expect({ name: def.name, ok: def.description.length > 30 }).toEqual({ name: def.name, ok: true });
});

// Phase 8 Task 6: what-if and the plan generator as tools (§11.7, §11.9, §13.4 "what should I do").
test('simulate_plan: cancelling Netflix and eating out less frees exactly those amounts', async () => {
  const base = await call('simulate_plan', {});
  const gym = await call('simulate_plan', { changes: [{ category: 'uiteten', delta_cents: -2000 }], commitment_removals: ['netflix'] });
  expect(gym.free_cents - base.free_cents).toBe(2000 + 1200);
  expect(gym.before).toEqual({ free_cents: base.free_cents, per_day_cents: base.per_day_cents });
  expect(gym.limits.find((l: { category: string }) => l.category === 'uiteten').limit_cents).toBe(base.limits.find((l: { category: string }) => l.category === 'uiteten').limit_cents - 2000);
  expect(await runTool('simulate_plan', '{"commitment_removals":["Nope"]}', ctx)).toEqual({ ok: false, error: expect.stringContaining('unknown fixed cost Nope') });
});

test('get_plan_proposal returns the generator\'s rows and its explanation', async () => {
  const j = await call('get_plan_proposal');
  expect(j.rows.length).toBeGreaterThan(0);
  expect(j.rows[0]).toEqual(expect.objectContaining({ category: expect.any(String), current_cents: expect.any(Number), proposed_cents: expect.any(Number), reason: expect.any(String) }));
  expect(j).toEqual(expect.objectContaining({ gap_cents: expect.any(Number), remaining_gap_cents: expect.any(Number), buffer_on_track: expect.any(Boolean) }));
});

test('get_health_score returns the stored rows as percentages and months, oldest first', async () => {
  const j = await call('get_health_score', { cycles: 3 });
  expect(j.rows).toHaveLength(3);
  expect(j.rows.at(-1)).toEqual({ cycle_start: expect.any(String), savings_rate_pct: 6, buffer_months: 0.4, fixed_ratio_pct: 75, discretionary_ratio_pct: 18 });
});

// Final review: the merchant filter matches the shown name only, so the model cannot probe raw descriptions.
test('query_transactions\' merchant filter never matches the raw bank description', async () => {
  const all = await call('query_transactions', { from: '2026-08-24', to: '2026-09-13' });
  expect(all.rows.length).toBeGreaterThan(0);
  expect((await call('query_transactions', { from: '2026-08-24', to: '2026-09-13', merchant: 'BEA' })).rows).toEqual([]);
  const name = all.rows[0].merchant as string;
  expect((await call('query_transactions', { from: '2026-08-24', to: '2026-09-13', merchant: name })).rows.length).toBeGreaterThan(0);
});
