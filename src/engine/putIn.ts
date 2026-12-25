import { addDays, monthlyOn } from '@/lib/dateMath';
import { cycleForDay, onPayday, type Cycle } from './cycle';
import { EARLY_DAYS } from './due';
import { billOpens, paidWindowDays } from './paidWindow';
import { usualDue } from './recurring';

// What one person puts on a joint account is a fixed cost of theirs (C8, rule 2 of the joint account; DECISIONS "a joint account"): the agreed amount of every month, whether it is there yet or
// not, and what comes above it on the day it came. The same money must never count in two periods, whatever the day it was sent on. Pure; both the owner's Left to spend and the forecast of the
// account go by it.

/** Money between the joint account and an account of one person that counts for them (not their savings, and not what they get from it every month: that is income). Above zero: put on it; below: taken out. */
export interface Transfer { id: number; day: string; cents: number }
/** A payment from the joint account that was only for this person: their own spending, which goes back to it. `marked`: the day that was said. */
export interface OwnPayment { id: number; day: string; marked: string; cents: number }
/** What is put in every month, on `dueDay`: `cents` for the due days from `from` on; the first amount also holds before its day. */
export interface Terms { amounts: readonly { from: string; cents: number; dueDay: number }[] }
export interface PutInFacts {
  payday: number | null;
  salaryDates?: string[]; // as for cycleForDay
  terms: Terms | null; // null: the owner left the amount empty, or it is somebody else's (likelyTerms)
  since: string; // the day the account was marked
  until?: string | null; // the day it became the owner's alone
  skipped?: readonly string[]; // due days of which the owner said that nothing more comes: they count what was put in
  transfers: readonly Transfer[]; // from the due day before the mark on, or longer
  own?: readonly OwnPayment[];
}
/** One due day: what counts for it, what was put in for it, what is still to come, and what came above it in its days. */
export interface PutMonth { due: string; agreedCents: number; inCents: number; missingCents: number; extraCents: number }
/** What counts on a day of its own: above the agreed amount, taken out (below zero), only for this person, and what of that went back (below zero). */
export interface PutEntry { day: string; cents: number }
export interface PutIn { months: PutMonth[]; entries: PutEntry[]; /** What still has to go back, by payment. */ open: { id: number; cents: number }[] }

const DAYS = paidWindowDays('monthly');
/** The last due day up to and including `day`, and the one after a due day (`n` months on). */
export const dueUpTo = (dueDay: number, day: string): string => { const [y, m] = day.split('-').map(Number), here = monthlyOn(y, m, dueDay); return here <= day ? here : monthlyOn(y, m - 1, dueDay); };
export const dueAfter = (dueDay: number, due: string, n = 1): string => { const [y, m] = due.split('-').map(Number); return monthlyOn(y, m + n, dueDay); };
/** The due day in whose days `day` falls: they begin a week before it (paidWindow.ts billOpens) and end where those of the next one begin. */
const monthOf = (dueDay: number, day: string): string => dueUpTo(dueDay, addDays(day, DAYS));

function walk(f: PutInFacts, terms: Terms | null, to: string): PutIn & { extras: PutEntry[] } {
  const periodOf = (day: string) => cycleForDay(f.payday, day, f.salaryDates);
  const samePeriod = (a: string, b: string) => periodOf(a).start === periodOf(b).start;
  // What was marked after its period had closed counts on the day it was marked: a closed period stays as it was seen (C8, D-2).
  const own = [...(f.own ?? [])].sort((a, b) => a.day.localeCompare(b.day) || a.id - b.id).map((o) => ({ ...o, open: o.cents, counts: periodOf(o.day).end < o.marked ? o.marked : o.day }));
  const entries: PutEntry[] = own.map((o) => ({ day: o.counts, cents: o.cents }));
  const outs: PutEntry[] = [], extras: PutEntry[] = [];

  const put = new Map<string, number>(), inFor = (due: string) => put.get(due) ?? 0;
  const agreedOn = (due: string) => (!terms || (f.until != null && due >= f.until) ? 0 : (terms.amounts.filter((a) => a.from <= due).at(-1) ?? terms.amounts[0])?.cents ?? 0);
  const missing = (due: string) => (f.skipped?.includes(due) ? 0 : agreedOn(due) - inFor(due));
  // The first month that counts: the first with its due day from the mark on, or an earlier one that something was put in for (R-3).
  let first = '9999';
  if (terms) { const due = dueUpTo(terms.amounts[0].dueDay, f.since); first = due < f.since ? dueAfter(terms.amounts[0].dueDay, due) : due; }
  /** Puts as much of it towards a month as fits there; what is left. */
  const fill = (due: string, cents: number): number => {
    const take = Math.min(cents, agreedOn(due) - inFor(due));
    if (take <= 0) return cents;
    put.set(due, inFor(due) + take);
    if (due < first) first = due;
    return cents - take;
  };

  type Own = (typeof own)[number];
  const openOf = (list: readonly Own[]) => list.reduce((a, o) => a + o.open, 0);
  const since = (day: string) => own.filter((o) => o.open > 0 && o.day <= day);
  const known = (day: string) => since(day).filter((o) => o.marked <= day);
  /** One of them to the cent, or all together. */
  const exactly = (cents: number, day: string): Own[] => { const list = since(day), one = list.find((o) => o.open === cents); return one ? [one] : openOf(list) === cents ? list : []; };
  /** Money that goes back for these, the oldest first; what is left. It is no extra, so it counts nowhere; back before the payment was marked in a later period, it takes the payment off there. */
  const back = (list: readonly Own[], cents: number, day: string): number => list.reduce((left, o) => {
    const take = Math.min(left, o.open);
    o.open -= take;
    if (take > 0 && o.counts > day) entries.push({ day, cents: take }, { day: o.counts, cents: -take });
    return left - take;
  }, cents);

  // On one day what was taken out first, then the largest that was put in: the month's own transfer before an extra.
  for (const t of [...f.transfers].sort((a, b) => a.day.localeCompare(b.day) || Number(a.cents > 0) - Number(b.cents > 0) || b.cents - a.cents || a.id - b.id)) {
    if (t.cents < 0) {
      const extra = extras.findIndex((e) => e.cents === -t.cents && samePeriod(e.day, t.day)); // an extra that is taken out again: neither happened
      if (extra >= 0) extras.splice(extra, 1); else outs.push({ day: t.day, cents: -t.cents });
      continue;
    }
    const due = terms && monthOf(terms.amounts[0].dueDay, t.day);
    let left = t.cents;
    if (!due || left !== agreedOn(due) || inFor(due) > 0) { // the month's own transfer is that before anything else, never money that comes back (M-4)
      const out = outs.findIndex((o) => o.cents === left && samePeriod(o.day, t.day));
      if (out >= 0) { outs.splice(out, 1); continue; }
      left = back(exactly(left, t.day), left, t.day);
    }
    if (terms && due) {
      left = fill(due, left);
      // What it has left can be the month before, that was late, or the next one, that comes early (R-1): to the cent, or with what goes back beside it. Anything else is an extra.
      const fits = (other: string) => left > 0 && missing(other) > 0 && [0, openOf(known(t.day))].includes(left - missing(other));
      const before = dueAfter(terms.amounts[0].dueDay, due, -1), next = dueAfter(terms.amounts[0].dueDay, due);
      if (before >= first && fits(before)) left = fill(before, left);
      if (t.day >= addDays(billOpens(next, 'monthly'), -EARLY_DAYS) && fits(next)) left = fill(next, left);
    }
    left = back(known(t.day), left, t.day);
    if (left > 0) left = back(exactly(left, t.day), left, t.day);
    if (left > 0) extras.push({ day: t.day, cents: left });
  }

  const months: PutMonth[] = [];
  for (let due = first; terms && (due <= to || inFor(due) > 0) && (f.until == null || due < f.until); due = dueAfter(terms.amounts[0].dueDay, due)) {
    const inCents = inFor(due), missingCents = missing(due);
    months.push({ due, agreedCents: inCents + missingCents, inCents, missingCents, extraCents: extras.filter((e) => monthOf(terms.amounts[0].dueDay, e.day) === due).reduce((a, e) => a + e.cents, 0) });
  }
  return { months, entries: [...entries, ...extras, ...outs.map((o) => ({ day: o.day, cents: -o.cents }))], open: own.map((o) => ({ id: o.id, cents: o.open })), extras };
}

/** The usual day of the largest amount of each of the last three months in which something was put in; null when nothing was. The same rows give the same day on every phone (M-1). */
export function usualPutDay(put: readonly PutEntry[]): number | null {
  const largest = new Map<string, PutEntry>();
  for (const p of [...put].sort((a, b) => a.day.localeCompare(b.day))) if (p.cents > 0 && p.cents >= (largest.get(p.day.slice(0, 7))?.cents ?? 0)) largest.set(p.day.slice(0, 7), p);
  return largest.size ? usualDue([...largest.values()].slice(-3).map((p) => p.day), 'commitment', 'monthly').day : null;
}

/**
 * What a person puts in every month when nobody said it: on the usual day of their largest transfer of each month, the lower sum of the last two months with a transfer, so that an extra or a first
 * deposit does not become the usual. Of the three months before only, and nothing before there are two: a single 300 is not 300 a month (M-5). Null when there is nothing to go by.
 */
export function likelyTerms(put: readonly PutEntry[]): Terms | null {
  const dueDay = usualPutDay(put);
  if (dueDay == null) return null;
  const sums = new Map<string, number>();
  for (const p of put) if (p.cents > 0) sums.set(monthOf(dueDay, p.day), (sums.get(monthOf(dueDay, p.day)) ?? 0) + p.cents);
  const months = [...sums.keys()].sort(), amounts = [{ from: months[0], cents: 0, dueDay }];
  for (let due = dueAfter(dueDay, months[0]); due <= dueAfter(dueDay, months[months.length - 1], 4); due = dueAfter(dueDay, due)) {
    const [a, b] = [1, 2, 3].map((n) => sums.get(dueAfter(dueDay, due, -n))).filter((c): c is number => c != null);
    amounts.push({ from: due, cents: b == null ? 0 : Math.min(a, b), dueDay });
  }
  return amounts.some((a) => a.cents > 0) ? { amounts } : null;
}

/** Which money was for which month, up to the due day `to`. Without terms they are likelyTerms, from what is no money that goes back. */
export function putIn(f: PutInFacts, to: string): PutIn {
  const bare = f.terms ? null : walk(f, null, to), terms = f.terms ?? likelyTerms(bare!.extras);
  const { extras: _extras, ...p } = terms ? walk(f, terms, to) : bare!;
  return p;
}

/**
 * What counts for this person in one period: the agreed amount of its due day, and what counts on a day in it. A due day belongs to a period by the payday itself, not by the day the salary came:
 * so each period has exactly one (R-2).
 */
export function countedIn(p: PutIn, payday: number | null, cycle: Pick<Cycle, 'start' | 'end'>): number {
  const due = onPayday(payday, cycle), sum = (list: readonly { cents: number }[]) => list.reduce((a, x) => a + x.cents, 0);
  return sum(p.months.filter((m) => m.due >= due.start && m.due <= due.end).map((m) => ({ cents: m.agreedCents }))) + sum(p.entries.filter((e) => e.day >= cycle.start && e.day <= cycle.end));
}
