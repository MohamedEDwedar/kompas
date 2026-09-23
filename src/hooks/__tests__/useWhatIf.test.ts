import { buildWhatIf, type WhatIfBase } from '../useWhatIf';
import { fixture } from '@/data/demo/fixture';
import { DEMO_NOW } from '@/lib/clock';
import { fixtureViews } from './views';
import { cycleFor } from '@/engine/cycle';
import { GYM_CENTS, NETFLIX_CENTS } from '@/data/demo/whatIf';

function demoBase(): WhatIfBase {
  const v = fixtureViews(fixture);
  const cycle = cycleFor(v.payday, DEMO_NOW);
  const fixedBudgetsCents = v.budgets.filter((b) => !['uiteten', 'kleding', 'bezorgd'].includes(b.key)).reduce((a, b) => a + b.limitCents, 0);
  return {
    incomeCents: v.incomeSources.find((s) => s.isPrimary)?.amountCents ?? 0,
    fixedCents: v.fixed.dueCents + v.fixed.paidCents,
    provisionsCents: v.provisionsCents,
    fixedBudgetsCents,
    days: cycle.days,
    gymCents: GYM_CENTS,
    netflixCents: NETFLIX_CENTS,
  };
}

// design/reference/en/plan-whatif.png (Task 4 note): the T4 engine was built for these exact figures —
// € 35 safe to spend per period, € 1 per day, € 250 savings, both toggles off.
test('buildWhatIf defaults reproduce the reference: € 35 / € 1 / € 250', () => {
  const m = buildWhatIf({ now: DEMO_NOW, lang: 'nl', base: demoBase() });
  expect(m.result).toEqual({ periodCents: 3500, dayCents: 113, saveCents: 25000 });
  // Order test (controller ruling 3) — prototype/parts/3-scan-plan.html's slider/toggle rows, verbatim.
  expect(m.sliders.map((s) => s.key)).toEqual(['uiteten', 'kleding', 'bezorgd', 'save']);
  expect(m.sliders.map((s) => s.valueCents)).toEqual([9000, 15000, 6000, 25000]);
  expect(m.toggles.map((tg) => tg.key)).toEqual(['gym', 'netflix']);
  expect(m.toggles.map((tg) => tg.off)).toEqual([false, false]);
  expect(m.toggles.map((tg) => tg.sub)).toEqual(['€ 29 per maand', '€ 12 per maand']);
});

test('buildWhatIf applies slider/toggle overrides', () => {
  const m = buildWhatIf({ now: DEMO_NOW, lang: 'nl', base: demoBase(), overrides: { uitetenCents: 0, gymOff: true } });
  expect(m.sliders.find((s) => s.key === 'uiteten')!.valueCents).toBe(0);
  expect(m.toggles.find((tg) => tg.key === 'gym')!.off).toBe(true);
  expect(m.result.periodCents).toBe(3500 + 9000 + 2900);
});

test('buildWhatIf translates the toggle sub text', () => {
  const m = buildWhatIf({ now: DEMO_NOW, lang: 'en', base: demoBase() });
  expect(m.toggles.map((tg) => tg.sub)).toEqual(['€ 29 per month', '€ 12 per month']);
});
