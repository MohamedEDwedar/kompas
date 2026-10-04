import { buildBudgets } from '../useBudgets';
import { fixture } from '@/data/demo/fixture';
import { DEMO_NOW } from '@/lib/clock';
import { fixtureViews } from './views';
import { arText } from '@/test-utils/arabic';

// Order test (controller ruling 3: the pixel gate can't see same-shape rows in the wrong order) —
// prototype/parts/7-js.html's BUDGETS array order, verbatim. Statuses/elapsed are computed here (not
// stubbed) from the same fixture Today.test.ts already proves against the reference figures.
test('buildBudgets reproduces the reference order, medians and pace statuses', () => {
  const v = fixtureViews(fixture);
  const m = buildBudgets({ now: DEMO_NOW, lang: 'nl', demo: v.demo, payday: v.payday, budgets: v.budgets, cycle: v.cycle });
  expect(m.rows.map((r) => r.key)).toEqual(['boodschappen', 'uiteten', 'bezorgd', 'koffie', 'vervoer', 'kleding', 'overig']);
  // design/reference/en/plan-budgets.png: groceries fine (green), eating out over (spent > limit),
  // delivery/coffee tight (ahead of pace), transport/clothing/other fine.
  expect(m.rows.map((r) => r.status)).toEqual(['fine', 'over', 'tight', 'tight', 'fine', 'fine', 'fine']);
  expect(m.elapsed).toBe(21 / 31);
  // Delivery, coffee & snacks and Other have no Nibud reference (fixture.ts referenceCents: null) — a
  // dash, not "€ 0".
  expect(m.rows.find((r) => r.key === 'koffie')!.nibud).toBe('—');
  expect(m.rows.find((r) => r.key === 'boodschappen')!.nibud).toBe('€ 420');
  expect(m.rows.map((r) => r.limit)).toEqual(['€ 480', '€ 90', '€ 60', '€ 40', '€ 120', '€ 150', '€ 80']);
  expect(m.total).toBe('€ 1.120 per periode · 24 aug – 23 sep');
});

// §5.11 / §12 item 17: the Nibud line under the meta opens the profile sheet; a row opens its limit sheet.
test('the Nibud line names the household and income band; each row carries what the limit sheet edits', () => {
  const v = fixtureViews(fixture);
  const base = { now: DEMO_NOW, demo: v.demo, payday: v.payday, budgets: v.budgets, cycle: v.cycle };
  expect(buildBudgets({ ...base, lang: 'nl' }).nibudLine).toBe('Nibud: alleen, € 2.000–2.750');
  expect(buildBudgets({ ...base, lang: 'en', profile: { household: 'couple', band: 'meer-3500' } }).nibudLine).toBe('Nibud: couple, more than €3,500');
  expect(buildBudgets({ ...base, lang: 'ar', profile: { household: 'family-2', band: 'tot-2000' } }).nibudLine).toBe(arText('Nibud: عائلة، حتى ⁦٢٬٠٠٠ يورو⁩'));
  const m = buildBudgets({ ...base, lang: 'en' });
  expect(m.profile).toEqual({ household: 'single', band: '2000-2750' });
  const g = m.rows[0];
  expect([g.categoryId, g.referenceCents, g.medianCents, g.limitCents]).toEqual([v.budgets[0].categoryId, 42000, 54000, 48000]);
});

// Q2: the row pace uses the same early-salary cycle as the hook's.
test('buildBudgets paces against the salary-snapped cycle', () => {
  const base = { now: new Date('2026-10-10T12:00:00+02:00'), lang: 'en' as const, demo: false, payday: 25, budgets: [], cycle: { start: '2026-09-22', end: '2026-10-24' } };
  expect(buildBudgets({ ...base, salaryDates: ['2026-09-22'] }).elapsed).toBeGreaterThan(buildBudgets(base).elapsed);
});
