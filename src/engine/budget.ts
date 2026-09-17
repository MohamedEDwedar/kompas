import type { Cycle } from './cycle';

export interface BudgetInput {
  incomeCents: number;
  fixedDueCents: number;
  provisionsCents: number;
  savingsCents: number;
  variableSpentCents: number;
  cycle: Cycle;
}
export interface SafeToSpend { safeCents: number; perDayCents: number; perDayEuros: number }
export type PaceStatus = 'fine' | 'tight' | 'over';

// docs/DECISIONS.md ruling C (2026-09-18): rent due on the payday belongs to the ending cycle — Phase 3, not here.
export function safeToSpend(i: BudgetInput): SafeToSpend {
  const safeCents = i.incomeCents - i.fixedDueCents - i.provisionsCents - i.savingsCents - i.variableSpentCents;
  const perDayCents = i.cycle.left > 0 ? Math.round(Math.max(0, safeCents) / i.cycle.left) : Math.max(0, safeCents);
  return { safeCents, perDayCents, perDayEuros: Math.floor(perDayCents / 100) };
}

export function elapsedFraction(c: Cycle): number {
  return c.elapsed / c.days;
}

export function paceStatus(spentCents: number, limitCents: number, c: Cycle): PaceStatus {
  if (limitCents <= 0) return spentCents > 0 ? 'over' : 'fine';
  if (spentCents > limitCents) return 'over';
  return spentCents / limitCents > elapsedFraction(c) + 0.05 ? 'tight' : 'fine';
}
