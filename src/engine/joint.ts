import { bookedOn } from '@/lib/bankDays';
import { addDays, daysBetween } from '@/lib/dateMath';
import { median } from '@/lib/stats';
import { reserveOf, type CommitmentRow } from './budget';
import { occurrenceFrom } from './occurrence';
import { debitPays, paidWindowDays } from './paidWindow';
import { dueAfter, dueUpTo, putIn, usualPutDay, type Terms, type Transfer } from './putIn';

// The money on a joint account, "the pot" (C8, rule 3 of the joint account; DECISIONS "a joint account"): is there enough on it until we put in again? It is nobody's Left to spend, so it has a
// forecast of its own. Not on Due's money (engine/due.ts): that runs from today and knows neither a transfer that is late nor money that is kept back. Pure.

/** Somebody who puts money on it. `terms`: what they said they put in every month; null: the owner of this phone left it empty, or it is somebody else (putIn.ts likelyTerms). */
export interface PotPerson { who: string; terms: Terms | null; transfers: readonly Transfer[]; skipped?: readonly string[] }
/** A bill of the account that no debit was seen for: to come, or a few days behind us. */
export interface PotBill { id: number; label: string; day: string; cents: number }
interface Dated { day: string; cents: number }
export interface PotFacts {
  today: string;
  since: string; // the day it was marked
  until?: string | null; // the day it became the owner's alone
  from: string; // the first day of which this phone has the bank's rows of it
  balance: Dated | null; // what the bank said was on it, on that day
  bills: readonly PotBill[]; // up to POT_DAYS ahead
  yearly: readonly (CommitmentRow & { debitDays?: readonly string[] })[]; // its quarterly and yearly fixed costs, and the days on which they were paid lately
  incomes: readonly Dated[]; // what is expected on it from elsewhere and has not come
  spent: readonly (Dated & { moved?: boolean })[]; // what left it beside the bills; money back is below zero. `moved`: to one of us or to savings, no spending
  people: readonly PotPerson[];
}
export interface Pot {
  /** Its month: from the usual day on which we put in (M-1) to the day before `until`. */
  start: string; until: string;
  /** What each has put in for the due day in this month, and already for the next. `agreedCents` null: not known. */
  puts: { who: string; due: string; inCents: number; agreedCents: number | null }[];
  /** Expected, and not in yet. */
  notIn: { who: string; day: string; cents: number }[];
  /** Kept back for its quarterly and yearly bills. */
  keptCents: number;
  /** What goes off it per day beside the bills. Null: nothing to go by, so there is no "enough", only what is left after the bills. */
  perDayCents: number | null;
  /** Left for shared costs until `until`: after the bills, what is kept back and what came early for the next month. Null: the balance is not known, or too old. */
  leftCents: number | null;
  /** What is over of that just before `until`. */
  overCents: number | null;
  /** The first day on which there is not enough: on a bill (`bill`), else before that day's transfers. */
  short: { day: string; cents: number; bill: boolean } | null;
  /** A bill of today or the coming three days is not covered by what is really there. */
  rings: boolean;
}

/** How far it looks ahead: a whole month, so next month's rent is in it. */
export const POT_DAYS = 31;
const STALE_DAYS = 7; // a balance older than this says nothing any more, as for "Can I afford it?"
const LATE_DAYS = paidWindowDays('monthly'); // a transfer counts as coming for as long as a monthly bill can be late
const PACE_DAYS = 7; // from its seventh day on this month says how fast it goes
const RING_DAYS = 3;

const sum = (list: readonly { cents: number }[]): number => list.reduce((a, x) => a + x.cents, 0);
const between = <T extends { day: string }>(list: readonly T[], from: string, before: string): T[] => list.filter((x) => x.day >= from && x.day < before);

/**
 * The higher of the usual, the middle one of the last three whole months, and this month so far, without its largest payment when that is more than half a usual month: one sofa is no pace, two are. With
 * nothing usual to go by, when it is more than half of all that went off it.
 */
function perDay(f: PotFacts, day: number, start: string, until: string): number | null {
  const whole = [-3, -2, -1].map((n) => dueAfter(day, start, n)).filter((s) => s >= f.from);
  const usual = whole.length ? median(whole.map((s) => { const end = dueAfter(day, s); return Math.round(sum(between(f.spent, s, end)) / daysBetween(s, end)); })) : null;
  const gone = f.balance ? daysBetween(start, f.balance.day) + 1 : 0;
  let soFar: number | null = null;
  if (gone >= PACE_DAYS && start >= f.from) {
    const spent = between(f.spent, start, addDays(f.balance!.day, 1)).filter((x) => !x.moved), largest = Math.max(0, ...spent.map((x) => x.cents)); // taken out once is no pace; every month, and it is in the usual
    soFar = Math.round((sum(spent) - (largest > (usual ? usual * daysBetween(start, until) : sum(spent)) / 2 ? largest : 0)) / gone);
  }
  return usual == null && soFar == null ? null : Math.max(0, usual ?? 0, soFar ?? 0);
}

/**
 * What is kept back of each quarterly and yearly bill: its part for every month of the pot since its last bill, but never from before the mark, for that was set aside on our own accounts, nor from
 * before the cost was in the plan (M-2). Nothing in the month in which the bill comes: it is a bill then. Nor once it is paid, a few days early (E-8).
 */
function keptBack(f: PotFacts, day: number, start: string, until: string): Map<number, number> {
  const nth = (d: string) => { const [y, m] = dueUpTo(day, d).split('-').map(Number); return y * 12 + m; };
  return new Map(f.yearly.flatMap((c) => {
    const next = occurrenceFrom(c, start, 1), part = reserveOf(c, { start, end: addDays(until, -1) });
    if (!next || next < until || part <= 0 || c.debitDays?.some((d) => debitPays(d, next, c.cadence))) return [];
    const begun = [f.since, c.reserveSince ?? '', c.startDate ?? ''].reduce((a, b) => (b > a ? b : a)), last = occurrenceFrom(c, addDays(start, -1), -1);
    const months = last && last >= begun ? nth(start) - nth(last) : nth(start) - nth(begun) + 1;
    return months > 0 ? [[c.id, Math.min(c.amountCents, part * months)] as [number, number]] : [];
  }));
}

export function pot(f: PotFacts): Pot {
  const { today, balance } = f, ahead = addDays(today, POT_DAYS);
  const day = usualPutDay(f.people.flatMap((p) => p.transfers)) ?? f.people.find((p) => p.terms)?.terms?.amounts.at(-1)?.dueDay ?? 1;
  const start = dueUpTo(day, today), until = dueAfter(day, start);
  const people = f.people.map((p) => {
    // The day on which somebody puts in is the one the bank shows, also my own: what I typed the other phone does not know (E-7).
    const own = usualPutDay(p.transfers), terms = p.terms && own != null ? { amounts: p.terms.amounts.map((a) => ({ ...a, dueDay: own })) } : p.terms;
    return { who: p.who, ...putIn({ payday: day, terms, since: f.since, until: f.until, skipped: p.skipped, transfers: p.transfers }, ahead) };
  });

  const puts = people.flatMap(({ who, months, entries }) => {
    const mine = months.filter((m) => m.due >= start && (m.due < until || m.inCents > 0)).map((m) => ({ who, due: m.due, inCents: m.inCents + m.extraCents, agreedCents: m.agreedCents || null }));
    return months.length ? mine : [{ who, due: start, inCents: sum(between(entries, start, until).filter((e) => e.cents > 0)), agreedCents: null }];
  });
  const expected = people.flatMap(({ who, months }) => months.filter((m) => m.missingCents > 0 && m.due <= ahead && addDays(m.due, LATE_DAYS) >= today).map((m) => ({ who, day: m.due, cents: m.missingCents })));
  const kept = keptBack(f, day, start, until), keptCents = [...kept.values()].reduce((a, c) => a + c, 0), pace = perDay(f, day, start, until);
  const out: Pot = { start, until, puts, notIn: expected.filter((e) => e.day <= today), keptCents, perDayCents: pace, leftCents: null, overCents: null, short: null, rings: false };
  if (!balance || daysBetween(balance.day, today) > STALE_DAYS) return out;

  // Everything runs from the day after the balance's own day: what the bank has not shown since then has gone off it as well.
  const from = addDays(balance.day, 1), gone = pace ?? 0, coming: Dated[] = [...expected, ...f.incomes.filter((i) => addDays(i.day, LATE_DAYS) >= today)];
  const early = sum(people.flatMap((p) => p.months.filter((m) => m.due >= until).map((m) => ({ cents: m.inCents }))));
  const here = from > today ? from : today;
  out.leftCents = balance.cents + sum(coming.filter((c) => c.day < until)) - sum(f.bills.filter((b) => b.day < until)) - keptCents - early - gone * daysBetween(from, here);
  out.overCents = pace == null ? null : out.leftCents - gone * daysBetween(here, until);

  // Day by day: the bills first, then what comes in. A bill that is behind the balance is still to be booked, and what is late counts as coming today.
  const arrives = coming.map((c) => ({ day: c.day < from ? today : c.day, cents: c.cents }));
  let money = balance.cents - keptCents;
  const dayOf = (d: string): Pot['short'] => {
    const bills = f.bills.filter((b) => (d === from ? b.day <= d : b.day === d)), ins = arrives.filter((c) => (d === from ? c.day <= d : c.day === d));
    for (const b of [...bills].sort((a, x) => a.day.localeCompare(x.day))) {
      money += (kept.get(b.id) ?? 0) - b.cents;
      kept.delete(b.id);
      if (money < 0) return { day: b.day, cents: -money, bill: true };
    }
    if (money < 0 && (ins.length || d === until)) return { day: d, cents: -money, bill: false };
    money += sum(ins) - gone;
    return null;
  };
  for (let d = from; d <= ahead && !out.short; d = addDays(d, 1)) out.short = dayOf(d);

  // The bell goes by what is really there. A transfer is late only when the bank has shown a later day than the one it is booked on; before that it has said nothing about it, and it counts.
  for (const b of f.bills.filter((x) => x.day >= today && x.day <= addDays(today, RING_DAYS)).sort((a, x) => a.day.localeCompare(x.day))) {
    const there = balance.cents + sum(coming.filter((c) => c.day <= b.day && balance.day <= bookedOn(c.day))) - sum(f.bills.filter((x) => x.day <= b.day)) - gone * Math.max(0, daysBetween(from, b.day));
    if (there < 0) { out.short = { day: b.day, cents: -there, bill: true }; out.rings = true; break; }
  }
  return out;
}
