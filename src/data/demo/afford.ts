import type { AffordPeriod, AffordReady, AffordSplit, AffordView, BeyondDue, SplitChoice } from '@/engine/afford';
import { moneyAhead, ordinaryPerDayCents, type SavingAsked } from '@/engine/due';
import { plannedInCents, type RunningPlan } from '@/engine/savings';
import { addDays, daysBetween, monthlyOn } from '@/lib/dateMath';
import { DEMO_DUE_END, PAYMENTS, SALARY } from './due';

// "Can I afford it?" in the demo (UI spec 5.12, prototype sh-afford and its states). The engine answers, as for real data, from the figures of the demo's Today and
// Due on 13 September: Left to spend 309,30 for 11 days, usually 30,71 a day, 2.052,55 on the accounts. A later period has 3.300 less 1.706 monthly costs, 165 set aside
// and 250 savings: 1.179. That of 24 September has 870, for Klarna takes 309 of it. A frame is the same household with one thing changed.
const TODAY = '2026-09-13', PAYDAY = 24, KLARNA = 30900, COSTS = 170600, SAVINGS = 25000, LEFT = 330000 - COSTS - 16500 - SAVINGS;
export type AffordFrame = 'later' | 'notyet' | 'since' | 'plan' | 'both' | 'bill' | 'income' | 'short' | 'no' | 'noplan' | 'day' | 'nobalance' | 'statement' | 'update' | 'reconnect'
  | 'nopayday' | 'baddate' | 'shared' | 'shared-even' | 'shared-own' | 'wish' | 'saving'; // wish: Sheet/WishDecide; saving: Sheet/WishDecide-Saving and Screen/PlanWishlist-Saving

const NOW: AffordPeriod = { start: '2026-08-24', end: DEMO_DUE_END, days: 11, leftCents: 30930, ordinaryPerDayCents: ordinaryPerDayCents({ safeCents: 30930, variableSpentCents: 64270 }, 31), takenOff: [{ label: 'Odido', amountCents: 2700 }] };
const LATER: AffordPeriod[] = Array.from({ length: 12 }, (_, k) => {
  const start = monthlyOn(2026, 9 + k, PAYDAY), end = addDays(monthlyOn(2026, 10 + k, PAYDAY), -1), days = daysBetween(start, end) + 1;
  return { start, end, days, leftCents: k === 0 ? LEFT - KLARNA : LEFT, ordinaryPerDayCents: Math.round(LEFT / days), takenOff: [] };
});

/** The saving plan of a wish: 2.000 from 24 September to 24 January. */
export const DEMO_PLAN: RunningPlan = { id: 90, label: 'Weekend in Rome', startsOn: '2026-09-24', deadline: '2027-01-24', monthlyCents: 40000, targetCents: 200000 };

interface Changed { balanceCents?: number | null; payments?: typeof PAYMENTS; plan?: true; beyondDue?: BeyondDue[]; view?: Partial<AffordReady>; since?: AffordReady['since'] }
interface Asked { name: string; amountCents: number; when?: string; split?: SplitChoice['mode']; yourCents?: number }
type Frame = Asked & { change?: Changed; none?: Exclude<AffordView, { ready: true }>; incomeUnknown?: true };

const bill = (label: string, amountCents: number, day: string) => ({ key: `pay:fixed_cost:99:${day}`, source: 'fixed_cost' as const, label, amountCents, day, target: { type: 'commitment' as const, id: 99 }, certain: true });
/** The fixed costs of the periods after Due's 60 days, or their accounts would seem full. */
const LATER_BILLS = LATER.slice(1).map((p) => bill('Vaste lasten', COSTS, addDays(p.start, 7)));
const old = (account: string, bank: 'none' | 'live' | 'ended') => ({ ready: false as const, missing: 'balance' as const, balanceAsOf: '2026-09-04', account, bank, old: 1, total: 2 });
const SNEAKERS: Asked = { name: 'Sneakers', amountCents: 12000 }, HEADPHONES: Asked = { name: 'Headphones', amountCents: 24900 }, SOFA: Asked = { name: 'Sofa', amountCents: 24000 };
const FRAMES: Record<AffordFrame, Frame> = {
  later: { ...SNEAKERS, change: { balanceCents: 45230, payments: [...PAYMENTS, bill('Water', 52600, '2026-10-15')] } },
  notyet: HEADPHONES,
  since: { ...SNEAKERS, change: { since: { day: '2026-09-08', cents: 12284, account: 'bunq', connected: false } } },
  plan: { name: 'Winter coat', amountCents: 18000, when: '1 Oct', change: { plan: true } },
  both: { ...HEADPHONES, change: { balanceCents: 25230 } },
  bill: { ...SNEAKERS, change: { balanceCents: 49230, payments: [...PAYMENTS, bill('Water', 12000, '2026-09-20')], beyondDue: [{ day: '2026-09-20', cents: 12000, returns: true, kind: 'shared', name: 'Water', on: '2026-09-20', wholeCents: 24000 }] } },
  income: { ...SNEAKERS, change: { balanceCents: 10000, view: { incomePendingCents: 330000 } } },
  short: { ...SNEAKERS, change: { balanceCents: 25230, payments: [...PAYMENTS, bill('Water', 150000, '2026-10-15')] } },
  no: { name: 'Weekend in Rome', amountCents: 200000 },
  noplan: { name: 'Used car', amountCents: 600000, change: { balanceCents: 650000 } },
  day: { name: 'Winter coat', amountCents: 35000, when: 'in November', change: { view: { unknown: [{ label: 'Water', day: null }] } } },
  nobalance: { ...SNEAKERS, change: { balanceCents: null } },
  statement: { ...SNEAKERS, none: old('bunq', 'none') },
  update: { ...SNEAKERS, none: old('ABN AMRO', 'live') },
  reconnect: { ...SNEAKERS, none: old('ABN AMRO', 'ended') },
  nopayday: { ...SNEAKERS, none: { ready: false, missing: 'income' } },
  baddate: { ...SNEAKERS, when: 'soon' },
  shared: { ...SOFA, split: 'equal' },
  'shared-even': { ...SOFA, split: 'income', incomeUnknown: true },
  'shared-own': { ...SOFA, split: 'custom', yourCents: 10000 },
  wish: { name: 'Sneakers', amountCents: 8000 },
  saving: { name: DEMO_PLAN.label, amountCents: DEMO_PLAN.targetCents, change: { plan: true } },
};

/** What the fields of the frame hold; without a frame the demo's own sneakers. */
export const demoAsked = (frame?: AffordFrame): Asked => (frame ? FRAMES[frame] : SNEAKERS);
/** The household is only there on the frames that share. */
export const demoSplit = (frame?: AffordFrame): AffordSplit | null =>
  (frame && FRAMES[frame].split ? { me: 'me', members: [{ id: 'me', splitIncomeCents: 330000 }, { id: 'sara', splitIncomeCents: FRAMES[frame].incomeUnknown ? null : 330000 }] } : null);

/** The demo's view for a thing bought on `on`. */
export function demoAffordView(on: string | null, frame?: AffordFrame): AffordView {
  const f = frame && FRAMES[frame];
  if (f?.none) return f.none;
  if (on != null && on > monthlyOn(2027, 9, 13)) return { ready: false, missing: 'date' };
  const { balanceCents = 205255, payments = PAYMENTS, since = null, beyondDue = [], plan, view }: Changed = f?.change ?? {};
  const plans = plan ? [DEMO_PLAN] : [];
  const periods = [NOW, ...LATER].map((p, i) => ({ ...p, leftCents: p.leftCents - plans.reduce((sum, x) => sum + plannedInCents(x, p), 0) - (i === 0 ? since?.cents ?? 0 : 0) }));
  const day = on != null && on > TODAY ? on : TODAY, at = periods.findIndex((p) => day <= p.end);
  // As Due has it (demo/due.ts): the 250 of this period has been moved, and every payday asks for it again; a plan puts its part aside then.
  const savings: SavingAsked[] = LATER.flatMap((p) => [{ day: p.start, cents: SAVINGS }, ...plans.map((x) => ({ day: p.start, cents: plannedInCents(x, p), planId: x.id, name: x.label })).filter((x) => x.cents > 0)]);
  return {
    ready: true, today: TODAY, day, target: periods[at], later: periods.slice(at + 1, at + 4), ahead: periods.slice(1), periods, payday: PAYDAY, buffer: null, incomePendingCents: 0, movedCents: 0, aheadCents: 0, plans,
    money: balanceCents == null ? null : moneyAhead({
      payments: [...payments, ...LATER_BILLS].sort((a, b) => a.day.localeCompare(b.day)), today: TODAY, incomes: [SALARY], balanceNowCents: balanceCents, perDayCents: 2812, periodEnd: DEMO_DUE_END,
      later: periods.slice(1).map((p) => ({ until: p.end, perDayCents: Math.round(p.leftCents / p.days) })), savings,
    }),
    beyondDue: [
      ...beyondDue,
      ...(since ? [{ day: TODAY, cents: since.cents, returns: false, kind: 'since' as const }] : []),
    ],
    since, balanceAsOf: balanceCents == null ? null : since?.day ?? '2026-09-12', noBalance: [], unknown: [],
    ...view,
  };
}
