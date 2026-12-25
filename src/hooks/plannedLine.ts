import type { PlannedPayment } from '@/data/repos/settleRows';
import { inPlanAs } from '@/i18n/compose';
import { sourceCents } from '@/lib/money';
import type { Lang } from '@/state/session';

// A payment between members that is in the plan (sharing/settleUp.ts settlesUp, keepInPlan), in words: on Today, and as a question on Plan → Shared.

/** Whose it is; two members can pay from one account. */
export const whoPays = (p: Pick<PlannedPayment, 'members'>): string => p.members.map((m) => m.name).join(' / ');
/** "€ 500 a month from Sara is in your plan as income". Only what comes every month says how often. */
export const plannedLine = (p: PlannedPayment, lang: Lang): string =>
  inPlanAs(p.kind, { amount: sourceCents(p.amountCents, { whole: p.amountCents % 100 === 0 }), name: whoPays(p), monthly: p.cadence === 'monthly' }, lang);
