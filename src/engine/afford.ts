import { addDays, daysBetween, monthlyOn } from '@/lib/dateMath';
import { commitmentPayments, liabilityPayments, paidBy, unbookedBills, unseenBills, type LooseDebit } from './agendaPayments';
import { cycleQuantities, inContract, incomeBetween, monthlyFixedCents, type CommitmentRow, type CycleInputs, type CycleQuantities } from './budget';
import { cycleContaining, type Cycle } from './cycle';
import type { AgendaPayment } from './agenda';
import { DUE_DAYS, laterPerDayCents, leftAfterOn, moneyAhead, ordinaryPerDayCents, perDayOn, type MoneyAhead } from './due';
import { instalmentsDue, type LiabilityFacts } from './outstanding';
import { movedForPlansCents, plannedInCents, plannedSavedCents, stillHerePerPlan, type PlannedSaving } from './savings';
import { shareOf } from './split';

// Can I afford it? (Clarity C7, spec section 6). Pure, integer cents. Yes needs both halves: the budget (what is left to spend) and the money (what
// is on the accounts, as Plan → Due counts it). A wrong yes is the worst answer there is, so in doubt it is not yes.
/** The part of the usual pace that must stay for daily life. */
export const KEEP_FRACTION = 0.5;
/** How many later periods "not yet" looks at. */
export const LATER_PERIODS = 3;
export const PLAN_MAX_PERIODS = 12;
/** A balance older than this many days gives no answer: what was bought and paid since is not in it (C-19). */
export const BALANCE_MAX_DAYS = 7;
/** For this many days a cost typed by hand whose day has passed may still have to leave the account (C-12), as far as the bank is known. */
export const UNSEEN_DAYS = 4;

export type AffordAnswer = 'yes' | 'notYet' | 'no';
export type AffordReason = 'fits' | 'tight' | 'below_zero' | 'short' | 'income_not_in' | 'buffer_low';

/** A period as the budget sees it. `days`: those left, today included. `ordinaryPerDayCents`: what is usual, over the whole period. `takenOff`: what Left to spend took off and is still to pay. */
export interface AffordPeriod { start: string; end: string; days: number; leftCents: number; ordinaryPerDayCents: number; takenOff: { label: string; amountCents: number }[] }

/**
 * What the budget alone says. It does not know the money in the account, so a thing that fits here can still leave the owner short at the
 * till: it is half of the answer and never shown as one. Hence no AffordAnswer and no boolean, and its yes carries no reason to show.
 */
export type BudgetHalf = { half: 'budget'; remainingCents: number; perDayAfterCents: number } & ({ budgetFits: true } | { budgetFits: false; because: Extract<AffordReason, 'tight' | 'below_zero'> });

/**
 * The one budget rule (P-1). The thing takes no more than what is left, and either no more than the amount of today, or it leaves at least
 * KEEP_FRACTION of the period's ordinary amount for every day that is left. What costs nothing always fits; nothing else does when nothing is left.
 */
export function budgetHalf(p: AffordPeriod, cents: number): BudgetHalf {
  const days = Math.max(1, p.days);
  const remainingCents = p.leftCents - Math.max(0, cents);
  const sum = { half: 'budget' as const, remainingCents, perDayAfterCents: Math.floor(Math.max(0, remainingCents) / days) };
  // Multiplied by the days, not divided: whole cents, no rounding at the edge.
  const fits = cents <= 0 || (cents <= p.leftCents && (cents * days <= p.leftCents || remainingCents >= KEEP_FRACTION * p.ordinaryPerDayCents * days));
  return fits ? { ...sum, budgetFits: true } : { ...sum, budgetFits: false, because: remainingCents < 0 ? 'below_zero' : 'tight' };
}

/** The same amount every payday from `startsOn`, but for the last one: on `readyOn` comes `lastCents`, what is then still missing. */
export interface SavingPlan { perPeriodCents: number; periods: number; lastCents: number; startsOn: string; readyOn: string }

/**
 * The shortest plan of equal amounts in whole euros that takes no more than half of any period it runs through (ruling C-7). `later`: the coming
 * periods in order, up to PLAN_MAX_PERIODS of them. The plan ends within them: about a period it does not know it promises nothing. Null: no such plan.
 */
export function savingPlan(cents: number, later: readonly AffordPeriod[], payday: number): SavingPlan | null {
  if (!(cents > 0)) return null;
  let poorest = Infinity;
  for (let periods = 1; periods <= Math.min(PLAN_MAX_PERIODS, later.length); periods++) {
    poorest = Math.min(poorest, later[periods - 1].leftCents);
    const room = Math.floor((poorest * (1 - KEEP_FRACTION)) / 100) * 100;
    if (!(room > 0)) return null;
    if (periods * room < cents) continue;
    const perPeriodCents = Math.ceil(cents / (periods * 100)) * 100;
    const startsOn = later[0].start;
    const [y, m] = startsOn.split('-').map(Number);
    // From the payday itself, not from startsOn: with payday 31 a period starts on 30 Sep and the next amount comes on 31 Oct.
    return { perPeriodCents, periods, lastCents: cents - (periods - 1) * perPeriodCents, startsOn, readyOn: monthlyOn(y, m + periods - 1, payday) };
  }
  return null;
}

/** What the answer is worked out from (affordView). `day`: the day of buying, never before today. */
export interface AffordReady {
  ready: true; today: string; day: string;
  target: AffordPeriod; // the period that holds `day`
  later: AffordPeriod[]; // the LATER_PERIODS after `target`: what "not yet" looks at
  ahead: AffordPeriod[]; // the PLAN_MAX_PERIODS after today's: a saving plan starts on the next payday, whatever day was asked
  money: MoneyAhead | null; // Due's own; null when no balance is known
  beyondDue: readonly BeyondDue[];
  /** The days between the last one the app knows of the bank (`day`) and today: at the usual pace they are counted as spent, on both sides (C-32). */
  since: SpentSince | null;
  incomePendingCents: number; // this period's main income while it is not in; else 0
  movedCents: number; // of what the saving plans put aside: moved to savings, so no longer on the accounts
  plans: readonly RunningPlan[]; // those that run
  payday: number; buffer: { balanceCents: number; monthlyFixedCents: number } | null;
  balanceAsOf: string | null; // up to which day the oldest account with a balance is known; null: of one of them no day is known
  noBalance: readonly string[]; // the accounts whose balance nobody knows, beside others that have one
  periods: AffordPeriod[]; // this one and every later one that is looked at, in order: each spends what it has itself, not what this one has (C-17)
  unknown: readonly { label: string; day: string | null }[]; // the bills the money check cannot see: on a day with an amount nobody knows, or on a day nobody knows
}
/**
 * Money Due counts on that will not be on the account on `day`; below zero: money that Due takes off and that stays. `returns`: it comes back by a settle-up, so it counts
 * within its own period only. `kind` says why, for the sentence: the others' part of a bill you pay (`shared`: `wholeCents` leaves the account), another share in a
 * later period (`share`), a cost typed by hand that the bank did not show (`unseen`), what you owe a member (`owed`), rows newer than the balance (`booked`), the days no
 * bank row covers (`since`), an income that came early (`income`), what a saving plan put aside (`plan`). `name`: the bill, the member, the income or the plan;
 * `on`: the day it is due, also when that has passed.
 */
export interface BeyondDue { day: string; cents: number; returns: boolean; kind: 'shared' | 'share' | 'unseen' | 'owed' | 'booked' | 'since' | 'income' | 'plan'; name?: string; on?: string; wholeCents?: number; planId?: number }
/** A saving plan that runs: the goal's id and name. */
export interface RunningPlan extends PlannedSaving { id: number; label: string }
/** Of the account that is known the shortest. `connected`: it is read from the bank, so no statement ends. The name is for the sheet, never for the Assistant. */
export interface SpentSince { day: string; cents: number; account: string; connected: boolean }
/** Where the rows of an account come from: statements, the bank, or the bank until its consent ended. */
export type BankLink = 'none' | 'live' | 'ended';
/**
 * Without a payday or an income there is no answer (P-17), nor for a day further than a year (P-7), nor on what a bank said more than a week ago (C-19):
 * `account` is the oldest one, known up to `balanceAsOf`; `old` of `total` accounts are too old. Its name is for the sheet, never for the Assistant (C-33).
 */
export type AffordView = AffordReady | { ready: false; missing: 'income' | 'date' } | { ready: false; missing: 'balance'; balanceAsOf: string; account: string; bank: BankLink; old: number; total: number };

/** `saving`: the plan that puts money aside for this thing. What it has put aside by then comes off the budget, never off the till. */
export interface AffordRequest { yourCents: number; fullCents: number; saving?: PlannedSaving & { id: number } }
/**
 * The accounts below zero. `day` and `cents`: the first day, nearly always by less than one day's money. `mostCents` on `mostDay`: the lowest they come before the
 * next income, so what is really missing (C-20). `beyondDueCents`: what had to come off by then that Due does not show.
 */
export interface Shortage { day: string; cents: number; mostCents: number; mostDay: string; beyondDueCents: number }
export interface AffordResult {
  answer: AffordAnswer; reason: AffordReason; period: { start: string; end: string; isLater: boolean };
  sum: { leftCents: number; thisCents: number; remainingCents: number; days: number; perDayAfterCents: number; usualPerDayCents: number };
  fullCents: number; takenOff: AffordPeriod['takenOff'];
  /** In the period of the thing, also when the budget is the reason. */
  short: Shortage | null;
  /** Beside a yes: the first other period within Due's 60 days that ends short, with the thing or without it (C-11). */
  laterShort: Shortage | null;
  fitsOn: string | null; plan: SavingPlan | null; balance: 'known' | 'unknown'; balanceAsOf: string | null; noBalance: readonly string[]; since: SpentSince | null; savedCents: number; unknown: string[];
  /** What the budget alone says of its period, also when the accounts are the reason. */
  budget: 'fits' | 'tight' | 'below_zero';
  /** Without the saving plans of other things it would fit: the one that takes the most of that period (C-50). */
  blockedBy: { name: string; cents: number } | null;
  /** When the accounts are short: what of it Due does not show, the largest first. The days without bank rows are in `since`. */
  heldBack: readonly BeyondDue[];
}

/** Everything the answer needs, read once (data/repos/afford.ts). Any day and any amount is then worked out in memory. */
export interface AffordFacts {
  today: string; payday: number | null; cycle: Cycle; salaryDates: string[]; inputs: CycleInputs; liabilities: LiabilityFacts[]; debitDays: ReadonlyMap<number, readonly string[]>;
  openCents: number; received?: { incomeId: number; until: string }; buffer: { balanceCents: number } | null; split: AffordSplit | null;
  accounts: readonly AffordAccount[]; // those that count
  plans: readonly (RunningPlan & { running: boolean })[]; // the saving plans, also those that ended: each takes its part off its own periods
  movedCents: number; // what went to savings since the first running plan began, less what came back
  looseDebits: readonly LooseDebit[]; // of the last weeks, those that nothing explains: not a fixed cost, not a move to an own account, not daily life (C-49)
  owed: readonly { name: string; cents: number; since: string }[]; // to the members of the household, by its own balance; a debit from `since` on can have paid it
  sharedIn: ((cycle: Cycle) => SharedCosts) | null; // null: no fixed cost is shared
  credits: readonly { incomeId: number; day: string }[]; // the incomes that came, from EARLY_DAYS before this period on: a credit of at least half its amount. The employer can pay other things too (C-22)
}
/**
 * `name`: the bank's, of an account that it brings in, for that is what is updated or connected again. `balanceDay`: the day of its balance, or up to which a statement without one ran.
 * `lastRow`: the day of the newest row of the bank. Both null: the app knows nothing of it (P-4). `rows`: what the bank's rows come to, per day, since its balance.
 */
export interface AffordAccount { name: string; bank: BankLink; hasBalance: boolean; balanceDay: string | null; lastRow: string | null; rows: readonly { day: string; cents: number }[] }
/** The fixed costs of one period, with the shares that hold in it. `others`, by the id of a cost that this member pays: the part of it that is not theirs. */
export interface SharedCosts { commitments: CommitmentRow[]; others: ReadonlyMap<number, number> }
/** An income booked this many days before its day is that day's: before Christmas a salary comes about a week early. An income of the month before is further away. */
export const EARLY_DAYS = 10;

/**
 * What a period usually has for daily life: Left to spend and what is spent, what it pays for orders of before (C-37), what a saving plan puts aside (`plannedCents`),
 * and the part of a quarterly or yearly bill that was not set aside for it, or all of it. That is not so in every period. Counted as usual, half of a little would be
 * enough to stay, and a yes would leave a few euros a day (C-30).
 */
function usually(q: CycleQuantities, commitments: readonly CommitmentRow[], plannedCents: number): { safeCents: number; variableSpentCents: number } {
  const monthly = new Set(commitments.flatMap((c) => (c.cadence === 'monthly' ? [c.id] : [])));
  return { safeCents: q.safeCents + q.instalmentsDueCents + plannedCents + q.fixedForLeft.reduce((sum, x) => (monthly.has(x.id) ? sum : sum + x.amountCents), 0), variableSpentCents: q.variableSpentCents };
}

/** A period as the budget sees it, from the terms of Left to spend. A later one has all its days left. */
function periodOf(f: CycleInputs, plans: readonly PlannedSaving[], takenOff: AffordPeriod['takenOff'] = [], q = cycleQuantities(f)): AffordPeriod {
  const c = f.cycle;
  return { start: c.start, end: c.end, days: c.left, leftCents: q.safeCents, ordinaryPerDayCents: ordinaryPerDayCents(usually(q, f.commitments, plannedIn(plans, c)), c.days), takenOff };
}

const plannedIn = (plans: readonly PlannedSaving[], c: { start: string; end: string }): number => plans.reduce((sum, p) => sum + plannedInCents(p, c), 0);

/** A later period: the same incomes and goals, its own part of a saving plan, fixed costs, shares, instalments, contracts and yearly amounts; nothing spent or paid yet. */
const projected = (f: AffordFacts, cycle: Cycle, commitments: CommitmentRow[]): CycleInputs =>
  ({ ...f.inputs, cycle, commitments, savingsTargetCents: f.inputs.savingsTargetCents - plannedIn(f.plans, f.cycle) + plannedIn(f.plans, cycle), paidCommitmentIds: [], receivedIncomeCents: 0, variableSpentCents: 0, cashCents: 0, pendingWishesCents: 0, instalments: instalmentsDue(f.liabilities, cycle) });

/** Incomes that came up to EARLY_DAYS before their day: they are in the balance, and Due counts their day again (but for a main salary of at most 3 days early). */
function earlyIncomes(f: AffordFacts): BeyondDue[] {
  const tomorrow = addDays(f.today, 1);
  const out = new Map<string, BeyondDue>();
  for (const c of f.credits) {
    const income = f.inputs.incomes.find((i) => i.id === c.incomeId);
    if (!income) continue;
    const known = f.received?.incomeId === income.id && f.received.until >= tomorrow;
    for (let day = known ? addDays(f.received!.until, 1) : tomorrow; day <= addDays(c.day, EARLY_DAYS); day = addDays(day, 1)) {
      const cents = incomeBetween([income], day, day);
      if (cents > 0) out.set(`${income.id}:${day}`, { day, cents, returns: false, kind: 'income', on: day });
    }
  }
  return [...out.values()];
}

/** The later of two days; one that is not known does not count. */
const later = (a: string | null, b: string | null): string | null => (a == null || (b != null && b > a) ? b : a);
const byDay = <T extends { day: string }>(xs: T[]): T[] => xs.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));

/**
 * The facts for a thing bought on `on` (null, today or a day that has passed: today). The money is Due's own; the periods are projected from this
 * one's inputs, each with its own terms (C-2).
 */
export function affordView(f: AffordFacts, on: string | null): AffordView {
  const { today, cycle, inputs } = f;
  const q = cycleQuantities(inputs);
  if (f.payday == null || q.incomeExpectedCents <= 0) return { ready: false, missing: 'income' };
  const [y, m, d] = today.split('-').map(Number);
  if (on != null && on > monthlyOn(y, m + 12, d)) return { ready: false, missing: 'date' };
  const day = on != null && on > today ? on : today;
  // Up to which day each account is known, the oldest first: the day of its balance, or of its newest row when that is later or there is no balance (C-31, C-47).
  const known = byDay(f.accounts.flatMap((a) => { const day = later(a.balanceDay, a.lastRow); return day == null ? [] : [{ ...a, day }]; }));
  const main = inputs.incomes.find((i) => i.isPrimary && i.cadence === 'monthly');
  // Due counts on a payday that is still to come; one that `received` covers brings nothing, and the credit that started the period can be a small one.
  const due = main && f.received?.incomeId === main.id && f.received.until > today ? f.received.until : today;
  const missing = main && f.salaryDates.length > 0 && !f.credits.some((c) => c.incomeId === main.id && c.day >= addDays(cycle.start, -EARLY_DAYS)) && incomeBetween([main], addDays(due, 1), cycle.end) === 0;
  // An income that was due before today may well be in when it does not show on a statement that ends before its day. On payday itself nobody has a newer
  // statement, and a bank that is read brings it in by itself (C-44).
  let payday = missing ? today : null;
  while (payday != null && payday > cycle.start && incomeBetween([main!], payday, payday) === 0) payday = addDays(payday, -1);
  const tooOld = known.filter((a) => a.day < addDays(today, -BALANCE_MAX_DAYS) || (a.bank !== 'live' && payday != null && payday < today && a.day < payday));
  if (tooOld.length) return { ready: false, missing: 'balance', balanceAsOf: tooOld[0].day, account: tooOld[0].name, bank: tooOld[0].bank, old: tooOld.length, total: f.accounts.length };

  // This period, those up to the one that holds the day, LATER_PERIODS more, and at least what a saving plan may run through (C-1).
  const cycles = [cycle];
  let at = cycle.end >= day ? 0 : -1;
  while (at < 0 || cycles.length <= Math.max(PLAN_MAX_PERIODS, at + LATER_PERIODS)) {
    cycles.push(cycleContaining(f.payday, addDays(cycles[cycles.length - 1].end, 1)));
    if (at < 0 && cycles[cycles.length - 1].end >= day) at = cycles.length - 1;
  }
  const to = cycles[cycles.length - 1].end;
  const payments = byDay([
    ...commitmentPayments({ commitments: inputs.commitments, paidIds: new Set(inputs.paidCommitmentIds), debitDays: f.debitDays, cycle, today, to }),
    ...liabilityPayments(f.liabilities, today, to),
  ]);

  // A quarterly or yearly bill stands there for what was not set aside for it yet, or not at all (C6, F-1), and every bill once, however often it falls in the period:
  // the whole bill, or twice, would name more than Left to spend took.
  const forLeft = new Map(q.fixedForLeft.map((x) => [x.id, x.amountCents]));
  const takenOff = payments.flatMap((p) => {
    if (p.day > cycle.end || p.amountCents == null || (p.source !== 'outstanding' && p.source !== 'fixed_cost')) return [];
    const cents = p.source === 'outstanding' ? p.amountCents : forLeft.get(p.target.id);
    if (p.source === 'fixed_cost') forLeft.delete(p.target.id);
    return cents == null ? [] : [{ label: p.label, amountCents: cents }];
  });
  // What was spent after the last day the app knows of the bank, up to yesterday, is in neither half: it is counted at the usual pace (C-32).
  const [seen] = known;
  const normal = usually(q, inputs.commitments, plannedIn(f.plans, cycle)), sinceCents = (days: number) => Math.round((Math.max(0, normal.safeCents + normal.variableSpentCents) * Math.max(0, days)) / cycle.days);
  const missed = seen ? daysBetween(seen.day, today) - 1 : 0;
  const since = sinceCents(missed) > 0 ? { day: seen.day, cents: sinceCents(missed), account: seen.name, connected: seen.bank !== 'none' } : null;

  // Rows that are newer than the balance of their account are not in it (C-40). Due does not know that yet.
  const newerCents = f.accounts.reduce((sum, a) => sum + (a.hasBalance && a.balanceDay != null ? a.rows.reduce((s, r) => (r.day > a.balanceDay! ? s + r.cents : s), 0) : 0), 0);

  const shares = cycles.map((c) => f.sharedIn?.(c)); // a share can start or stop in between (C-23)
  const periods = cycles.map((c, i) => (i === 0 ? periodOf(inputs, f.plans, takenOff, q) : periodOf(projected(f, c, shares[i]?.commitments ?? inputs.commitments), f.plans)));
  if (since) periods[0] = { ...periods[0], leftCents: periods[0].leftCents - sinceCents(Math.min(missed, daysBetween(cycle.start, today))) }; // a day before payday was the last period's
  const target = periods[at];

  // The bank takes a shared bill whole from the one who pays it; Due and `inputs` have this member's part. The rest is missing until it is settled.
  const partnersPart = (id: number, on: string, when = on, i = 0): BeyondDue[] => {
    const cents = shares[i]?.others.get(id), own = shares[i]?.commitments.find((c) => c.id === id);
    return cents && own ? [{ day: when, cents, returns: true, kind: 'shared', name: own.label, on, wholeCents: cents + own.amountCents }] : [];
  };
  // Due has the shares of this period for every day. What a later one takes more or less than that, and the rest of a bill that this member pays.
  const sharedBills = cycles.flatMap((c, i): BeyondDue[] => {
    if (!shares[i]) return [];
    const onDue = payments.filter((p) => p.day >= c.start && p.day <= c.end);
    const real = i === 0 ? onDue : commitmentPayments({ commitments: shares[i]!.commitments, paidIds: new Set(), debitDays: f.debitDays, cycle: c, today: c.start, to: c.end });
    const bills = new Map<string, { id: number; label: string; day: string; cents: number }>();
    const add = (ps: readonly AgendaPayment[], sign: 1 | -1) => ps.forEach((p) => {
      if (p.source === 'fixed_cost') bills.set(p.key, { id: p.target.id, label: p.label, day: p.day, cents: (bills.get(p.key)?.cents ?? 0) + sign * (p.amountCents ?? 0) });
    });
    add(real, 1);
    add(onDue, -1);
    return [...bills.values()].flatMap((b) => [...(b.cents ? [{ day: b.day, cents: b.cents, returns: false, kind: 'share' as const, name: b.label, on: b.day }] : []), ...partnersPart(b.id, b.day, b.day, i)]);
  });

  // Counted from the last day that is known: what was booked after it nobody sees.
  const yesterday = addDays(today, -1), unseenSince = addDays(seen && seen.day < yesterday ? seen.day : yesterday, 1 - UNSEEN_DAYS);

  // What a plan has put aside, and puts aside in the later periods, stays on the account and is not there for another thing.
  const running = f.plans.filter((p) => p.running), movedCents = movedForPlansCents(running, inputs.savingsTargetCents - plannedIn(f.plans, cycle), f.movedCents, cycle.end);
  const here = stillHerePerPlan(running, 0, movedCents, cycle.end);
  const reserved = cycles.flatMap((c, i) => running.flatMap((p, k): BeyondDue[] => {
    const cents = i === 0 ? here[k] : plannedInCents(p, c);
    return cents ? [{ day: i === 0 ? today : c.start, cents, returns: false, kind: 'plan', name: p.label, planId: p.id }] : [];
  }));

  const labelOf = (id: number) => inputs.commitments.find((c) => c.id === id)?.label;
  const paid = paidBy(f.looseDebits);
  const unseen = unseenBills(inputs.commitments, f.debitDays, paid, unseenSince, today, (id) => shares[0]?.others.get(id) ?? 0);
  // What you owe your partner is still on your account and not yours, whatever Due says (C-35, C-45). Only they can record that you paid it; until then the bank shows it.
  const owed = f.owed.filter((o) => !paid(o.cents, (day) => day >= o.since));

  return {
    ready: true, today, day, target, later: periods.slice(at + 1, at + 1 + LATER_PERIODS), ahead: periods.slice(1, 1 + PLAN_MAX_PERIODS), periods, payday: f.payday,
    money: inputs.balanceNowCents == null ? null : moneyAhead({
      payments, today, incomes: inputs.incomes, balanceNowCents: inputs.balanceNowCents, perDayCents: q.perDayCents, openCents: f.openCents, received: f.received,
      periodEnd: cycle.end, nextPerDayCents: laterPerDayCents(q, inputs.incomes, cycle),
    }),
    beyondDue: [
      ...unbookedBills(inputs.commitments, f.debitDays, today).flatMap((b) => partnersPart(b.id, b.due, today)),
      ...unseen.flatMap((b): BeyondDue[] => [{ day: today, cents: b.amountCents, returns: false, kind: 'unseen', name: labelOf(b.id), on: b.due }, ...partnersPart(b.id, b.due, today)]),
      ...owed.map((o): BeyondDue => ({ day: today, cents: o.cents, returns: false, kind: 'owed', name: o.name })),
      ...(newerCents ? [{ day: today, cents: -newerCents, returns: false, kind: 'booked' as const }] : []),
      ...(since ? [{ day: today, cents: since.cents, returns: false, kind: 'since' as const }] : []),
      ...sharedBills,
      ...earlyIncomes(f),
      ...reserved,
    ],
    movedCents,
    plans: running,
    since,
    incomePendingCents: missing ? main.amountCents : 0,
    buffer: f.buffer && { balanceCents: f.buffer.balanceCents, monthlyFixedCents: monthlyFixedCents(inputs.commitments.filter((c) => inContract(c, today))) },
    balanceAsOf: f.accounts.some((a) => a.hasBalance && a.balanceDay == null) ? null : known.find((a) => a.hasBalance)?.day ?? null,
    noBalance: inputs.balanceNowCents == null ? [] : f.accounts.filter((a) => !a.hasBalance).map((a) => a.name),
    unknown: [
      ...payments.filter((p) => p.source === 'fixed_cost' && p.amountCents == null).map((p) => ({ label: p.label, day: p.day })),
      ...inputs.commitments.filter((c) => c.cadence !== 'monthly' && c.dueMonth == null && !c.estimate).map((c) => ({ label: c.label, day: null })),
      ...f.liabilities.filter((l) => !l.schedule.length && (l.instalmentCents == null || l.dueDay == null) && !(l.balanceKnown && l.balanceCents <= 0)).map((l) => ({ label: l.label, day: null })),
    ],
  };
}

/** An amount that a period pays from its own amount per day. */
interface Spend { period: AffordPeriod; cents: number }
/** What such a period has left over for daily life. */
const restOf = (s: Spend) => Math.max(0, s.period.leftCents - s.cents);
/** The same per day, rounded as Left to spend is. */
const perDayAfter = (s: Spend) => Math.round(restOf(s) / Math.max(1, s.period.days));

// Due's figure of a day, kept with the money it was read from: every amount that is typed asks for the same days again.
const dueDays = new WeakMap<MoneyAhead, Map<string, number>>();
function dueOn(m: MoneyAhead, day: string): number {
  let days = dueDays.get(m);
  if (!days) dueDays.set(m, (days = new Map()));
  let cents = days.get(day);
  if (cents === undefined) days.set(day, (cents = leftAfterOn(m, day)!));
  return cents;
}

/**
 * The money check: whether, when and by how much the accounts go below zero from `day`, a day of the last period of `spends`, to the end of that period, with
 * `fullCents` paid on `day`; null when they do not. It is Due with the thing as one more payment. `spends` are all the periods from this one on: Due has one amount per day for the days after
 * this period, here each goes at its own pace (C-17), and one that pays for the thing has less per day, or its cost would come off twice.
 * `extraCents`: money that is not in yet, to see whether that alone is what is missing. `freedCents`: what the plan of this very thing put aside, which `beyondDue` holds back.
 */
function shortOn(v: AffordReady, m: MoneyAhead, day: string, fullCents: number, spends: readonly Spend[], extraCents = 0, freedCents = 0): Shortage | null {
  const last = spends[spends.length - 1], p = last.period;
  const from = (q: AffordPeriod) => (q.start > m.today ? q.start : m.today);
  // What Due takes for the days that are past, less what they really take: the periods that are over on `day` to the cent, the last one per day.
  const over = spends.slice(0, -1).reduce((sum, s) => sum + perDayOn(m, from(s.period)) * daysBetween(from(s.period), addDays(s.period.end, 1)) - restOf(s), 0);
  const freedPerDay = perDayOn(m, from(p)) - perDayAfter(last);
  const beyond = (d: string) => v.beyondDue.reduce((sum, x) => (x.day <= d && (!x.returns || x.day >= p.start) ? sum + x.cents : sum), 0) - freedCents;
  const left = (d: string) => dueOn(m, d) + extraCents - beyond(d) - fullCents + over + freedPerDay * daysBetween(from(p), d);
  let short: Shortage | null = null;
  const below = (d: string, cents: number) => {
    if (cents >= 0) return;
    short ??= { day: d, cents: -cents, mostCents: 0, mostDay: d, beyondDueCents: 0 };
    if (-cents > short.mostCents) short = { ...short, mostCents: -cents, mostDay: d, beyondDueCents: beyond(d) };
  };
  for (let d = day; d <= p.end; d = addDays(d, 1)) below(d, left(d));
  // Due does not take the amount of the day itself. On the last evening it is gone too, and the next income is not in: all that the period had left, to the cent.
  below(p.end, left(p.end) + perDayAfter(last) * daysBetween(from(p), p.end) - restOf(last));
  return short;
}

// What the money check holds back in a period for the plan of the thing itself: buying it is what that money is for. What was moved to savings counts as its own: it must
// come back first.
const freedBy = (v: AffordReady, saving: AffordRequest['saving']) => (p: AffordPeriod): number => {
  if (!saving) return 0;
  const now = v.periods[0].end, later = v.periods.filter((q) => q.start > now && q.start <= p.start);
  const [here] = stillHerePerPlan([saving, ...v.plans.filter((x) => x.id !== saving.id)], 0, v.movedCents, now, saving);
  return here + later.reduce((sum, q) => sum + plannedInCents(saving, q), 0);
};

// Every period spends all it has left, so it is not the thing that makes a later one short: a bill is, for which too little was put aside. The income of this
// period that is not in yet is taken as in: it is no news about a later one.
// `yourCents`: what of the thing is gone in a period after its own, for by then the others have paid their part. With a saving plan that is not all in the period
// of the thing: what was put aside is gone too, so without the thing these accounts would hold more (`savedCents` above 0: "with or without this" is not true).
// Its plan ends then, and the later periods have their parts to spend.
function laterShort(v: AffordReady, m: MoneyAhead, cents: number, yourCents: number, saving: AffordRequest['saving']): Shortage | null {
  const until = addDays(v.today, DUE_DAYS), freed = freedBy(v, saving);
  for (const p of v.periods) {
    if (p.start <= v.today || p.start === v.target.start || p.start > until) continue;
    const spends = v.periods.filter((q) => q.start <= p.start).map((period) => ({ period, cents: period.start === v.target.start ? cents : saving && period.start > v.target.start ? -plannedInCents(saving, period) : 0 }));
    const short = shortOn(v, m, p.start, p.start > v.target.start ? yourCents : 0, spends, v.incomePendingCents, p.start > v.target.start ? freed(p) : 0);
    if (short && short.day <= until) return short;
  }
  return null;
}

/**
 * The thing does not fit in the period, and would without the parts of the saving plans of other things: the plan that takes the most of it (C-50). The usual amount
 * per day has those parts in it already.
 */
function blockedBy(p: AffordPeriod, cents: number, others: readonly RunningPlan[]): AffordResult['blockedBy'] {
  const parts = others.map((x) => ({ name: x.label, cents: plannedInCents(x, p) })).filter((x) => x.cents > 0);
  if (!parts.length || !budgetHalf({ ...p, leftCents: p.leftCents + parts.reduce((sum, x) => sum + x.cents, 0) }, cents).budgetFits) return null;
  return parts.reduce((most, x) => (x.cents > most.cents ? x : most));
}

/** What Due does not show of a shortage in the period `p`, the largest first. What a plan put aside over the periods is one thing; its own plan (`savingId`) is no reason. */
function heldBack(v: AffordReady, p: AffordPeriod, short: Shortage, savingId: number | undefined): BeyondDue[] {
  const out: BeyondDue[] = [];
  for (const x of v.beyondDue) {
    if (x.cents <= 0 || x.kind === 'since' || x.day > short.mostDay || (x.returns && x.day < p.start) || (x.kind === 'plan' && x.planId === savingId)) continue;
    const k = x.kind === 'plan' ? out.findIndex((y) => y.kind === 'plan' && y.planId === x.planId) : -1;
    if (k >= 0) out[k] = { ...out[k], cents: out[k].cents + x.cents };
    else out.push(x);
  }
  return out.sort((a, b) => b.cents - a.cents);
}

/** The answer (amendments 0.1). Null when there is none to give: no amount, or amounts that make no sense. */
export function affordAnswer(v: AffordReady, r: AffordRequest): AffordResult | null {
  const { yourCents, fullCents, saving } = r;
  if (![yourCents, fullCents].every(Number.isSafeInteger) || yourCents <= 0 || fullCents < yourCents) return null;
  // What a period still has to pay: a plan has put aside more by a later one.
  const savedBy = (p: AffordPeriod) => (saving ? Math.min(yourCents, plannedSavedCents(saving, p.end)) : 0);
  const centsIn = (p: AffordPeriod) => yourCents - savedBy(p);
  const freed = freedBy(v, saving);
  const cents = centsIn(v.target);
  const m = v.money, half = budgetHalf(v.target, cents);
  const budgetFits = (p: AffordPeriod) => budgetHalf(p, centsIn(p)).budgetFits;
  const before = (p: AffordPeriod): Spend[] => v.periods.filter((q) => q.start < p.start).map((period) => ({ period, cents: 0 }));
  const shortage = (p: AffordPeriod, day: string, extraCents = 0) => (m ? shortOn(v, m, day, fullCents, [...before(p), { period: p, cents: centsIn(p) }], extraCents, freed(p)) : null);
  // The income that is not in is all that is missing. Without a balance nothing says that this period can do without it.
  const waits = (p: AffordPeriod, day: string) => v.incomePendingCents > 0 && budgetFits(p) && (m ? !!shortage(p, day) && !shortage(p, day, v.incomePendingCents) : p.start <= v.today);

  const short = shortage(v.target, v.day);
  // Beside a day it fits on stands what falls due in the period of that day (M-3).
  const namedTo = (fitsOn?: string) => (fitsOn && v.periods.find((p) => p.start === fitsOn)?.end) || v.target.end;
  const result = (answer: AffordAnswer, reason: AffordReason, o: { fitsOn?: string; plan?: SavingPlan | null; laterShort?: Shortage | null } = {}): AffordResult => ({
    answer, reason, period: { start: v.target.start, end: v.target.end, isLater: v.target.start > v.today },
    sum: { leftCents: v.target.leftCents, thisCents: cents, remainingCents: half.remainingCents, days: v.target.days, perDayAfterCents: half.perDayAfterCents, usualPerDayCents: v.target.ordinaryPerDayCents },
    fullCents, takenOff: v.target.takenOff, short, laterShort: o.laterShort ?? null, fitsOn: o.fitsOn ?? null, plan: o.plan ?? null, balance: m ? 'known' : 'unknown', balanceAsOf: v.balanceAsOf, noBalance: v.noBalance, since: v.since, savedCents: savedBy(v.target), 
    budget: half.budgetFits ? 'fits' : half.because, blockedBy: half.budgetFits ? null : blockedBy(v.target, cents, v.plans.filter((p) => p.id !== saving?.id)), heldBack: short ? heldBack(v, v.target, short, saving?.id) : [],
    unknown: [...new Set(v.unknown.filter((x) => x.day == null || x.day <= namedTo(o.fitsOn)).map((x) => x.label))],
  });

  if (waits(v.target, v.day)) return result('notYet', 'income_not_in');
  if (half.budgetFits && !short) return result('yes', 'fits', { laterShort: m && laterShort(v, m, cents, yourCents, saving) });
  const reason = half.budgetFits ? 'short' : half.because;
  // A thing with a plan of its own fits when that is ready, which can be further away than the periods "not yet" looks at.
  const ready = saving ? v.periods.filter((p) => p.start > v.target.end && p.start <= saving.deadline && p.end >= saving.deadline && !v.later.includes(p)) : [];
  const next = [...v.later, ...ready].find((p) => budgetFits(p) && !shortage(p, p.start));
  if (next) return result('notYet', reason, { fitsOn: next.start });
  if (v.later.some((p) => waits(p, p.start))) return result('notYet', 'income_not_in'); // a later period would do, but no date is promised on money that is not in

  // No. The Buffer is only named when covering what is missing would bring it below a month of fixed costs, and it holds one now.
  const missing = Math.max(0, -half.remainingCents, short?.mostCents ?? 0), b = v.buffer;
  const breaksBuffer = !!b && b.monthlyFixedCents > 0 && b.balanceCents >= b.monthlyFixedCents && b.balanceCents - missing < b.monthlyFixedCents;
  // A plan is offered when the accounts can also pay all of it on its last day.
  const plan = savingPlan(cents, v.ahead, v.payday);
  const saves = plan ? [...before(v.ahead[0]), ...v.ahead.slice(0, plan.periods).map((period, k) => ({ period, cents: k === plan.periods - 1 ? plan.lastCents : plan.perPeriodCents }))] : [];
  const pays = plan && (!m || !shortOn(v, m, plan.readyOn, fullCents, saves));
  return result('no', breaksBuffer ? 'buffer_low' : reason, { plan: pays ? plan : null });
}

export type SplitChoice = { mode: 'equal' } | { mode: 'income' } | { mode: 'custom'; yourCents: number };
export interface AffordSplit { me: string; members: { id: string; splitIncomeCents: number | null }[] }

/**
 * Your part of a shared thing, for the budget (you pay all of it at the till): what you typed, or a half, or by income; those two are the whole amount when there is
 * nobody to share with. You are the payer, so you take an odd cent. `fellBack`: by income was asked, an income is missing, and this is half; the answer must say so (C-3).
 */
export function yourShare(fullCents: number, choice: SplitChoice | null, split: AffordSplit | null): { cents: number; fellBack: boolean } {
  if (choice?.mode === 'custom') return { cents: Math.min(fullCents, Math.max(0, Math.round(choice.yourCents))), fellBack: false };
  if (!choice || !split || split.members.length < 2 || !split.members.some((m) => m.id === split.me)) return { cents: fullCents, fellBack: false };
  const incomes = Object.fromEntries(split.members.map((m) => [m.id, m.splitIncomeCents]));
  const { shares, fellBack } = shareOf(fullCents, { mode: choice.mode }, split.members.map((m) => m.id), incomes, split.me);
  return { cents: shares.get(split.me) ?? fullCents, fellBack };
}
