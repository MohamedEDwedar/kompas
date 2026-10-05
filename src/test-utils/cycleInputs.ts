import { cycleFor } from '@/engine/cycle';
import type { CommitmentRow, CycleInputs } from '@/engine/budget';

// The demo cycle (24 Aug – 23 Sep 2026, day 21) as engine inputs, shared by the budget and cycle-close tests.
export const demoCycle = cycleFor(24, new Date('2026-09-13T12:00:00+02:00'));
export const monthly = (id: number, label: string, amountCents: number, dueDay: number): CommitmentRow => ({ id, label, amountCents, cadence: 'monthly', dueDay, dueMonth: null, categoryKey: 'wonen' });
export const inputs: CycleInputs = {
  cycle: demoCycle,
  incomes: [{ id: 1, amountCents: 330000, cadence: 'monthly', dayOfMonth: 24, month: null, isPrimary: true }],
  commitments: [monthly(1, 'Huur', 115000, 24), monthly(2, 'Energie', 14500, 1), monthly(3, 'Zorgverzekering', 14200, 28), monthly(4, 'Odido', 2700, 15), monthly(5, 'Ziggo', 5200, 10), monthly(6, 'Sportschool', 2900, 1), monthly(7, 'Netflix', 1200, 6), monthly(8, 'Spotify', 1100, 9), monthly(9, 'Gemeente', 9500, 28), monthly(10, 'Autoverzekering', 6800, 3)],
  paidCommitmentIds: [2, 4, 5, 6, 7, 8, 10, 3, 9],
  receivedIncomeCents: 330000,
  provisionsMonthlyCents: 16500,
  savingsTargetCents: 25000,
  variableSpentCents: 64270,
  cashCents: 0,
  pendingPurchasesCents: 0,
  instalments: [],
  liabilitiesCents: 41200,
  balanceNowCents: 181240,
};

