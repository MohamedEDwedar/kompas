import { simulate } from '../whatIf';

// Mirrors prototype/parts/7-js.html whatIf(): fixed = 1830 - (gym off?29:0) - (nf off?12:0);
// variable = 480+40+120+80 + s1+s2+s3; free = 3300 - fixed - 165 - s4 - variable; day = free/31.
// design/reference/en/plan-whatif.png (captured after whatIf() ran at boot, with both toggles at
// their default "off" position, i.e. neither cost removed) shows "Safe to spend per period € 35",
// "Per day € 1" and "Savings per month € 250" — € 35 = 3300 - 1830 - 165 - 250 - (720 + 90+150+60).
test('defaults reproduce the reference: € 35 per period, € 1 per day, € 250 save', () => {
  const r = simulate({
    incomeCents: 330000,
    fixedCents: 183000,
    provisionsCents: 16500,
    fixedBudgetsCents: 72000,
    sliders: [
      { key: 'uiteten', cents: 9000 },
      { key: 'kleding', cents: 15000 },
      { key: 'bezorgd', cents: 6000 },
    ],
    toggles: [
      { key: 'gym', cents: 2900, off: false },
      { key: 'netflix', cents: 1200, off: false },
    ],
    saveCents: 25000,
    days: 31,
  });
  expect(r.periodCents).toBe(3500);
  expect(r.dayCents).toBe(113); // Math.round(3500 / 31), whole cents — €1.13, displays as "€ 1"
  expect(r.saveCents).toBe(25000);
});

test('toggling a fixed cost off frees it up in the period figure', () => {
  const r = simulate({
    incomeCents: 330000,
    fixedCents: 183000,
    provisionsCents: 16500,
    fixedBudgetsCents: 72000,
    sliders: [
      { key: 'uiteten', cents: 9000 },
      { key: 'kleding', cents: 15000 },
      { key: 'bezorgd', cents: 6000 },
    ],
    toggles: [
      { key: 'gym', cents: 2900, off: true },
      { key: 'netflix', cents: 1200, off: false },
    ],
    saveCents: 25000,
    days: 31,
  });
  expect(r.periodCents).toBe(3500 + 2900);
});
