// What the demo's explanation of Health is made of: the figures of sh-explain-health. Due takes the page's rows (due.ts); Outstanding and
// Left to spend read what their screens read.
import type { HealthRow } from '@/engine/health';

/** € 3.300 received: 250 moved to savings (8 %), a Buffer of 960 (0,4 months of 1.830 fixed and 570 usual variable spending), 1.830 fixed (55 %), 289,70 spent freely (9 %). */
export const DEMO_HEALTH: { incomeCents: number; movedCents: number; bufferCents: number; usualVariableCents: number; fixedCents: number; discretionaryCents: number; row: HealthRow } = {
  incomeCents: 330000, movedCents: 25000, bufferCents: 96000, usualVariableCents: 57000, fixedCents: 183000, discretionaryCents: 28970,
  row: { savingsRateBps: 758, bufferMonthsX100: 40, fixedRatioBps: 5545, discretionaryRatioBps: 878 },
};
