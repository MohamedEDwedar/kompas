import type { Db } from '../db';
import type { AgendaPayment } from '@/engine/agenda';
import type { CycleInputs, CycleQuantities } from '@/engine/budget';
import type { Cycle } from '@/engine/cycle';
import type { DueItem } from '@/engine/due';

export async function loadPayments(_db: Db, _now: Date, _days: number): Promise<{ today: string; cycle: Cycle; salaryDates: string[]; inputs: CycleInputs; payments: AgendaPayment[] }> {
  throw new Error('not built yet');
}

export async function loadDue(_db: Db, _now: Date, _days?: number): Promise<{ items: DueItem[]; cycle: Cycle; q: CycleQuantities; balanceNowCents: number | null }> {
  throw new Error('not built yet');
}
