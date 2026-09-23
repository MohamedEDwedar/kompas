import { buildInsights } from '../useInsights';
import { buildCompare } from '../useCompare';
import { buildGroceries } from '../useGroceries';
import { fixture } from '@/data/demo/fixture';
import { demoAnalytics } from '@/data/demo/analytics';
import { DEMO_NOW } from '@/lib/clock';
import { fixtureViews } from './views';

const input = { ...fixtureViews(fixture), analytics: demoAnalytics, now: DEMO_NOW, lang: 'nl' as const };
test('overview headline and bar pairs', () => {
  const m = buildInsights(input);
  expect(m.variableCents).toBe(64200);
  expect(m.deltaCents).toBe(12000);
  expect(m.barPairs[1]).toEqual(expect.objectContaining({ label: 'Uit eten', over: true }));
  expect(m.donut.centerTop).toBe('€ 312');
  expect(m.leaks).toHaveLength(3);
});
test('compare table against previous period', () => {
  const m = buildCompare(input, 'previous');
  expect(m.rows.find((r) => r.label === 'Kleding')!.delta).toEqual({ text: '+ € 60', tone: 'tight' });
  expect(m.totals).toEqual({ a: '€ 642', b: '€ 522', delta: { text: '+ € 120', tone: 'tight' } });
});
test('groceries level 2 has nine subcategories plus the without-receipt row', () => {
  const m = buildGroceries(input);
  expect(m.rows).toHaveLength(9);
  expect(m.withoutReceipt.pct).toBe(22);
  expect(m.coveragePct).toBe(78);
});
