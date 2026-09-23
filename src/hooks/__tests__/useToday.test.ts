import { buildToday } from '../useToday';
import { fixture } from '@/data/demo/fixture';
import { DEMO_NOW } from '@/lib/clock';
import { updatedAt } from '@/i18n/compose';
import { fixtureViews } from './views';

test('buildToday reproduces the Today reference figures', () => {
  const m = buildToday({ ...fixtureViews(fixture), now: DEMO_NOW, lang: 'nl' });
  expect(m.hero?.safeCents).toBe(41230);
  expect(m.cycle?.left).toBe(11);
  // HeroExplain's breakdown (Task 8): the same figures safeToSpend() already combines into `hero`.
  expect(m.explain).toEqual({ incomeCents: 330000, fixedCents: 183000, provisionsCents: 16500, savingsCents: 25000, variableCents: 64270, freeCents: 41230, perDayCents: 3748, days: 11 });
  expect(m.categories.find((c) => c.categoryKey === 'kleding')).toEqual({ categoryKey: 'kleding', label: 'Kleding', spentCents: 9600, limitCents: 15000 });
  expect(m.rulers.map((r) => r.status)).toEqual(['fine', 'over', 'fine']);
  expect(m.latest).toHaveLength(2);
  expect(m.toConfirm).toEqual({ fixed: 3, receipts: 2 });
});

// buildToday must never read the session store itself — sync.text (like every other translated string on
// the model) comes only from the `lang` argument it was called with (ruling H: 12:02Z -> 14:02 local).
test('buildToday resolves sync.text from its lang argument, not the session store', () => {
  const base = fixtureViews(fixture);
  expect(buildToday({ ...base, now: DEMO_NOW, lang: 'nl' }).sync.text).toBe(updatedAt('14:02', 'nl'));
  expect(buildToday({ ...base, now: DEMO_NOW, lang: 'en' }).sync.text).toBe(updatedAt('14:02', 'en'));
});
