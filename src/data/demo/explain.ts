// What the demo's explanations of Due and Health are made of: the figures of sh-explain-due and sh-explain-health. Outstanding and
// Left to spend read what their screens read.
import type { DueItem } from '@/engine/due';
import type { HealthRow } from '@/engine/health';

/** Still to pay in the demo's period: Odido (fixture cost 3), 27,00 on 15 Sep. */
export const DEMO_DUE: Pick<DueItem, 'source' | 'label' | 'day' | 'amountCents' | 'target'>[] = [
  { source: 'fixed_cost', label: 'Odido', day: '2026-09-15', amountCents: 2700, target: { type: 'commitment', id: 3 } },
];

/** € 3.300 received: 250 moved to savings (8 %), a Buffer of 960 (0,4 months), 1.830 fixed (55 %), 289,70 spent freely (9 %). */
export const DEMO_HEALTH: { incomeCents: number; movedCents: number; bufferCents: number; fixedCents: number; discretionaryCents: number; row: HealthRow } = {
  incomeCents: 330000, movedCents: 25000, bufferCents: 96000, fixedCents: 183000, discretionaryCents: 28970,
  row: { savingsRateBps: 758, bufferMonthsX100: 40, fixedRatioBps: 5545, discretionaryRatioBps: 878 },
};
