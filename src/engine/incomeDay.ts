import type { IncomeRow } from './budget';
import type { Cycle } from './cycle';

// The day an income comes against the day it should. Types and stubs only: the tests come first (K-12).
export const EARLY_DAYS = 10;
export const LATE_DAYS = 5;
export const SEEN_DAYS = 45;
export interface Received { incomeId: number; until: string; credited?: string }
export const stillToCome = (_income: IncomeRow, _received: Received | undefined, _today: string): number => 0;
export const savingDays = (cycle: Pick<Cycle, 'start' | 'end'>, _salaryDates: readonly string[]): { start: string; end: string } => ({ start: cycle.start, end: cycle.end });
