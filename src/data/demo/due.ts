import type { AgendaPayment } from '@/engine/agenda';
import type { IncomeRow } from '@/engine/budget';
import { dueList, type DueInput, type DueItem } from '@/engine/due';

// Plan → Due in the demo (Screen/PlanDue, -Short, -Empty): the payments of the Fixed costs and Outstanding frames up to 6 October. What is
// left after each is worked out by the engine, as for real data, from the figures of the demo's Today on 13 September.
const TODAY = '2026-09-13';
/** The last day of the demo's period. */
export const DEMO_DUE_END = '2026-09-23';
/** Left to spend of the negative Today, which the short frame goes with. */
export const DEMO_SHORT_LEFT_CENTS = -8410;

// Fixed costs of the fixture, by id.
const cost = (id: number, label: string, amountCents: number, day: string, certain = true): AgendaPayment =>
  ({ key: `pay:fixed_cost:${id}:${day}`, source: 'fixed_cost', label, amountCents, day, target: { type: 'commitment', id }, certain });
const klarna = (amountCents: number, day: string): AgendaPayment =>
  ({ key: `pay:outstanding:1:${day}`, source: 'outstanding', label: 'Klarna', amountCents, day, target: { type: 'liability', id: 1 }, certain: true });

export const PAYMENTS: AgendaPayment[] = [
  cost(3, 'Odido', 2700, '2026-09-15'), cost(1, 'Huur', 115000, '2026-09-24'), cost(7, 'Zorgverzekering', 14200, '2026-09-28'), klarna(20600, '2026-09-28'),
  cost(2, 'Energie · Eneco', 14500, '2026-10-01'), cost(8, 'Sportschool', 2900, '2026-10-01', false), cost(5, 'Autoverzekering', 6800, '2026-10-03'), klarna(10300, '2026-10-05'),
  cost(9, 'Netflix', 1200, '2026-10-06'),
];
const NOTICE: AgendaPayment = { key: 'pay:contract_notice:2:2026-10-08', source: 'contract_notice', label: 'Energie · Eneco', amountCents: null, day: '2026-10-08', target: { type: 'commitment', id: 2 }, certain: true };
export const SALARY: IncomeRow = { id: 1, amountCents: 330000, cadence: 'monthly', dayOfMonth: 24, month: null, isPrimary: true };

/** `state`: the screen's `?state=`. Short: € 940 on the accounts, nothing left per day and the income not in; empty: no payment. */
export function demoDueInput(state: string | null): DueInput | null {
  if (state === 'empty') return null;
  if (state === 'short') return { payments: [...PAYMENTS, NOTICE], today: TODAY, incomes: [], balanceNowCents: 94000, perDayCents: 0 };
  return {
    payments: PAYMENTS, today: TODAY, incomes: [SALARY], balanceNowCents: 205255,
    // 309,30 over the 11 days to payday; from 24 September on that period's own amount (C7, C-17): 3.300 less 1.706 monthly costs, 165 set aside, 250 savings and
    // Klarna's 309 is 870, over 30 days. The 250 of this period has been moved; on payday it is asked for again (C6, M-3).
    perDayCents: 2812, periodEnd: DEMO_DUE_END, later: [{ until: '2026-10-23', perDayCents: 2900 }], savings: [{ day: '2026-09-24', cents: 25000 }],
  };
}
export const demoDueItems = (state: string | null): DueItem[] => { const i = demoDueInput(state); return i ? dueList(i) : []; };
