import { makeTestDb } from '@/data/__tests__/testDb';
import { seedDemo } from '@/data/demo/seed';
import { seedTaxonomy } from '@/data/seed';
import { accounts, categories, commitments } from '@/data/schema';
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

// 58996: the three yearly costs set € 165,00 aside; Brabant Water (€ 29,00 per quarter) sets nothing aside and was paid on 5 Sep, so it counts in full (Clarity C6). The demo's Klarna order (receipt 7, pay later) falls due on 5 Oct, in the next cycle, so no instalment is due in this one (Clarity C1 decision 7.3).
// The figure the real Today shows for this data (useToday's engine path). The demo's own hero (€ 309,30) comes from
// the fixture's fixed-cost total, not the engine, so it is not the number to match here.
test('get_cycle_summary returns the hero figure, the cycle and the pace per category', async () => {
  const j = await call('get_cycle_summary');
  expect(j).toMatchObject({ safe_cents: 58996, set_aside_cents: 16500, income_expected_cents: 330000, variable_spent_cents: 64270, days_left: 11, cycle: { start: '2026-08-24', end: '2026-09-23' } });
  expect(j.safe_cents).toBe(j.income_expected_cents - j.fixed_monthly_due_cents - j.instalments_due_cents - j.set_aside_cents - j.savings_target_cents - j.variable_spent_cents);
  expect(j).not.toHaveProperty('provisions_cents');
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
  expect(j.items.every((i: { kind: string }) => ['commitment', 'instalment'].includes(i.kind))).toBe(true);
  expect(typeof j.balance_after_cents).toBe('number');
});

// T7-g: a bill that has passed and is not booked yet is still in the balance, so the answer takes it off too.
test('get_upcoming takes a bill that is not booked yet off the balance after', async () => {
  const own = makeTestDb().db;
  await seedTaxonomy(own);
  const [cat] = await own.select().from(categories).limit(1);
  await own.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0000000001', name: 'R', balanceCents: 500000, createdAt: 't' });
  await own.insert(commitments).values({ label: 'Huur', amountCents: 100000, cadence: 'monthly', dueDay: 12, categoryId: cat.id, confirmed: 1, active: 1, merchantKey: 'name:huur' });
  const r = await runTool('get_upcoming', '{"days":40}', { db: own, now: DEMO_NOW, payday: 24, lang: 'nl' }); // today 13 September, the rent of the 12th not booked
  expect(r.ok && JSON.parse(r.json)).toMatchObject({ items: [{ date: '2026-10-12' }], balance_after_cents: 500000 - 100000 - 100000 });
});

test('every read tool answers on the demo data, with as_of and a cycle, and passes minimisation', async () => {
  const any = { from: '2026-08-24', to: '2026-09-13', category: 'boodschappen', amount_cents: 1000, key: 'snacks-zoet', level: 'subcategory', store: 'Albert Heijn' };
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
  const water = await call('simulate_plan', { commitment_removals: ['Brabant Water'] });
  expect(water.free_cents - base.free_cents).toBe(2900); // it sets nothing aside, so its bill of this period comes free
  const holiday = await call('simulate_plan', { commitment_removals: ['Vakantie'] });
  expect(holiday.free_cents - base.free_cents).toBe(10000); // a yearly cost frees what it sets aside each period, not its € 1.200
  expect(await runTool('simulate_plan', '{"commitment_removals":["Nope"]}', ctx)).toEqual({ ok: false, error: expect.stringMatching(/unknown fixed cost Nope; .*that counts in this cycle$/) });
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

// Winkels Task 6 (stores spec §2.5.4): store_spend resolves a store through the store identity (its name, then its
// spellings, then a fuzzy name) and returns the screen's exact total, read-only.
describe('store_spend', () => {
  const setup = async () => {
    const { storeDb, CYCLE, TODAY, NOW } = require('@/test-utils/storeFixture');
    const { recordVariant, setAlias } = require('@/data/repos/stores');
    const s = await storeDb();
    await s.rule('name:ALBERT HEIJN', 'Albert Heijn', 'boodschappen');
    await s.bank('name:ALBERT HEIJN', '2026-09-12', -6742);
    await s.bank('name:AH TO GO', '2026-09-14', -455);
    await s.bank('name:ALBERT HEIJN', '2026-09-15', 1000);
    await s.bank('name:ALBERT HEIJN', '2026-08-01', -9999);
    await recordVariant(s.db, 'name:AH TO GO', 'AH to go', 'app', '2026-09-14');
    await setAlias(s.db, 'name:AH TO GO', 'name:ALBERT HEIJN', 'link', null, NOW);
    await s.rule('iban:NL00RABO0123456789', 'Coolblue B.V.', 'elektronica');
    await s.bank('iban:NL00RABO0123456789', '2026-09-10', -24900);
    const c: ToolCtx = { db: s.db, now: new Date('2026-09-20T10:00:00Z'), payday: 24, lang: 'nl' };
    return { ...s, CYCLE, TODAY, c };
  };
  const run = async (c: ToolCtx, args: object) => {
    const r = await runTool('store_spend', JSON.stringify(args), c);
    if (!r.ok) throw new Error(r.error);
    return JSON.parse(r.json);
  };

  test('"ah" resolves through a spelling to Albert Heijn, with the same total as the store screen', async () => {
    const { db, c, CYCLE, TODAY } = await setup();
    const { storeDetail } = require('@/services/stores/queries');
    const d = await storeDetail(db, 'name:ALBERT HEIJN', { cycle: CYCLE, today: TODAY });
    const j = await run(c, { store: 'ah' });
    expect(j).toMatchObject({ store: { key: 'name:ALBERT HEIJN', name: 'Albert Heijn' }, total_cents: d.cycleCents, count: 2, link: '/shopping/shops/name%3AALBERT%20HEIJN' });
    expect(j.total_cents).toBe(6742 + 455 - 1000);
    expect((await run(c, { store: 'Albert Heijn', from: '2026-08-01', to: '2026-08-31' })).total_cents).toBe(9999);
    expect(registry.get('store_spend')!.write).toBeFalsy();
  });

  test('an unknown store is not_found with up to 3 suggestions; a store known only by its IBAN carries no IBAN', async () => {
    const { c } = await setup();
    const j = await run(c, { store: 'Albert Hein' });
    expect(j.store.name).toBe('Albert Heijn'); // fuzzy
    const none = await run(c, { store: 'Zeeman' });
    expect(none).toMatchObject({ error: 'not_found' });
    expect(none.suggestions.length).toBeLessThanOrEqual(3);
    const cool = await run(c, { store: 'coolblue' });
    expect(cool).toMatchObject({ store: { key: null, name: 'Coolblue B.V.' }, total_cents: 24900, link: null });
    expect(JSON.stringify(cool)).not.toMatch(/NL00RABO/);
  });

  // Clarity C6, Task 12b point 7: a path parameter is decoded twice, so a percent sign in the shop's key is encoded once more (pathParam).
  test('the link of a shop with a percent sign in its name opens that shop', async () => {
    const { c, bank, rule } = await setup();
    await rule('name:100% PURE', '100% Pure', 'kleding');
    await bank('name:100% PURE', '2026-09-03', -1500);
    expect(await run(c, { store: '100% Pure' })).toMatchObject({ store: { key: 'name:100% PURE' }, total_cents: 1500, link: '/shopping/shops/name%3A100%2525%20PURE' });
  });

  // Stores follow-up 2: a store named by a transfer's "Naam:" line (a possible private person) is not named back.
  test('a transfer-named store without a legal form comes back withheld, with no key or link naming it', async () => {
    const { c, bank, rule } = await setup();
    await rule('name:J. DE VRIES', 'J. de Vries', 'hobby');
    await bank('name:J. DE VRIES', '2026-09-03', -4500, { descriptionRaw: 'SEPA Overboeking   Naam: J. de Vries   Omschrijving: les', displayName: 'J. de Vries' });
    const j = await run(c, { store: 'de vries' });
    expect(j).toMatchObject({ store: { key: null, name: '(name withheld)' }, total_cents: 4500, link: null });
    expect(JSON.stringify(j)).not.toMatch(/Vries|VRIES/);
    expect(JSON.stringify(await run(c, { store: 'zzz qqq' }))).not.toMatch(/Vries/);
  });
});

// Final review: the merchant filter matches the shown name only, so the model cannot probe raw descriptions.
test('query_transactions\' merchant filter never matches the raw bank description', async () => {
  const all = await call('query_transactions', { from: '2026-08-24', to: '2026-09-13' });
  expect(all.rows.length).toBeGreaterThan(0);
  expect((await call('query_transactions', { from: '2026-08-24', to: '2026-09-13', merchant: 'BEA' })).rows).toEqual([]);
  const name = all.rows[0].merchant as string;
  expect((await call('query_transactions', { from: '2026-08-24', to: '2026-09-13', merchant: name })).rows.length).toBeGreaterThan(0);
});

test('subcategory rows carry their category, and get_patterns reads a ranked key', async () => {
  const movers = await call('get_movers');
  for (const r of [...movers.up, ...movers.down]) expect(r.category).toEqual(expect.any(String));
  for (const r of (await call('get_ranked', { level: 'subcategory' })).rows) expect(r.category).toEqual(expect.any(String));
  for (const r of (await call('compare_cycles', { level: 'subcategory' })).rows) expect(r.category).toEqual(expect.any(String));
  const [top] = (await call('get_ranked', { level: 'subcategory', parent: 'boodschappen' })).rows;
  expect((await call('get_patterns', { key: top.key })).per_buy.cents).toBeGreaterThan(0);
});
