// Can I afford it? (Clarity C7): stubs, the code follows its tests.
export const KEEP_FRACTION = 0.5;
export const LATER_PERIODS = 3;
export const PLAN_MAX_PERIODS = 12;

export type AffordAnswer = 'yes' | 'notYet' | 'no';
export type AffordReason = 'fits' | 'tight' | 'below_zero' | 'short' | 'income_not_in' | 'buffer_low';
export interface AffordPeriod { start: string; end: string; days: number; leftCents: number; ordinaryPerDayCents: number; takenOff: { label: string; amountCents: number }[] }
export type BudgetHalf = { half: 'budget'; remainingCents: number; perDayAfterCents: number } & ({ budgetFits: true } | { budgetFits: false; because: Extract<AffordReason, 'tight' | 'below_zero'> });
export interface SavingPlan { perPeriodCents: number; periods: number; startsOn: string; readyOn: string }
export type SplitChoice = { mode: 'equal' } | { mode: 'income' } | { mode: 'custom'; yourCents: number };
export interface AffordSplit { me: string; members: { id: string; splitIncomeCents: number | null }[] }

const notBuilt = (): never => { throw new Error('not built yet'); };
export const budgetHalf = (_p: AffordPeriod, _cents: number): BudgetHalf => notBuilt();
export const savingPlan = (_cents: number, _later: readonly AffordPeriod[], _payday: number): SavingPlan | null => notBuilt();
export const yourShare = (_fullCents: number, _choice: SplitChoice | null, _split: AffordSplit | null): number => notBuilt();
