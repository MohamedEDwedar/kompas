import { buildPlanHub } from '../usePlan';
import { buildFixed } from '../useFixed';
import { buildBudgets } from '../useBudgets';
import { fixture } from '@/data/demo/fixture';
import { DEMO_NOW } from '@/lib/clock';
import { fixtureViews } from './views';

test('plan hub rows carry the prototype values', () => {
  const m = buildPlanHub({ ...fixtureViews(fixture), now: DEMO_NOW, lang: 'nl' });
  expect(m.counts).toEqual({ fixed: 12, income: 2, senders: 2 });
  expect(m.rows.map((r) => r.value)).toEqual(['€ 3.300 op de 24e', '€ 1.830 per maand, 14 posten', '€ 165 per maand opzij', 'Buffer 32 %', '€ 1.120 per periode', '€ 329 geparkeerd', '€ 412', 'Energie loopt af 1 mrt']);
  expect(m.preview).toHaveLength(3);
});
test('fixed costs grouped by category with paid/expected labels', () => {
  const m = buildFixed({ ...fixtureViews(fixture), now: DEMO_NOW, lang: 'nl' });
  expect(m.summary).toBe('€ 1.830 per maand · deze periode betaald € 680, nog € 1.150');
  expect(m.groups.map((g) => g.title)).toEqual(['Wonen', 'Verzekeringen', 'Abonnementen']);
  expect(m.groups[0].rows[0].status).toEqual({ text: 'verwacht 24 sep', tone: 'ink-2' });
  expect(m.groups[0].rows[2].status).toEqual({ text: '2 periodes niet gezien', tone: 'tight' });
});
test('budgets table rows', () => {
  const m = buildBudgets({ ...fixtureViews(fixture), now: DEMO_NOW, lang: 'nl' });
  expect(m.total).toBe('€ 1.120 per periode · 24 aug – 23 sep');
  expect(m.rows[0]).toEqual(expect.objectContaining({ label: 'Boodschappen', nibud: '€ 420', median: '€ 540', limit: '€ 480' }));
  expect(m.rows[2].nibud).toBe('—');
});
