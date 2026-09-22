// exactly whatIf() in prototype/parts/7-js.html: free = income - fixed(after toggles) - provisions
// - save - (fixedBudgets + sliders); day = free / days, rounded to whole cents — the prototype's
// eur0(free/31) formats with Intl maximumFractionDigits:0, i.e. rounds to the nearest whole euro, same
// as src/engine/budget.ts's safeToSpend perDayCents.
export interface WhatIfInput {
  incomeCents: number;
  fixedCents: number;
  provisionsCents: number;
  fixedBudgetsCents: number;
  sliders: { key: string; cents: number }[];
  toggles: { key: string; cents: number; off: boolean }[];
  saveCents: number;
  days: number;
}

export function simulate(i: WhatIfInput): { periodCents: number; dayCents: number; saveCents: number } {
  const fixedAfterToggles = i.toggles.reduce((cents, t) => cents - (t.off ? t.cents : 0), i.fixedCents);
  const slidersCents = i.sliders.reduce((sum, s) => sum + s.cents, 0);
  const periodCents = i.incomeCents - fixedAfterToggles - i.provisionsCents - i.saveCents - (i.fixedBudgetsCents + slidersCents);
  return { periodCents, dayCents: Math.round(periodCents / i.days), saveCents: i.saveCents };
}
