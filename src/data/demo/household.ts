import type { PlannedPayment } from '../repos/settleRows';

// The demo household's money (Clarity C8): Mohamed is this phone, Sara the partner.

/** Sara's € 500 a month, found as income before there was a household (?state=sharedQuestion on Today, ?state=inplan on Plan → Shared). */
export const DEMO_ASKED: PlannedPayment = { kind: 'income', id: 0, label: 'S. Jansen', amountCents: 50000, cadence: 'monthly', members: [{ id: 'sara', name: 'Sara' }] };
