import { buildBudgets } from '../useBudgets';
import { fixture } from '@/data/demo/fixture';
import { DEMO_NOW } from '@/lib/clock';
import { fixtureViews } from './views';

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
