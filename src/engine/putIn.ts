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
/** What is put in every month: `cents` on `dueDay`, for the due days from `from` on. The day stands with its amount, so that another day moves no month behind us (E-2). The first also holds before its day. */
export interface Terms { amounts: readonly { from: string; cents: number; dueDay: number }[] }
export interface PutInFacts {
  payday: number | null;
  salaryDates?: string[]; // as for cycleForDay
  terms: Terms | null; // null: the owner left the amount empty, or it is somebody else's (likelyTerms)
  since: string; // the day the account was marked
  until?: string | null; // the day it became the owner's alone: what is moved to it from then on is their own money, and nothing more is waited for
  skipped?: readonly string[]; // due days of which the owner said that nothing more comes: they count what was put in
  transfers: readonly Transfer[]; // from the due day before the mark on, or longer
  own?: readonly OwnPayment[];
}
/** One due day: what counts for it, what was put in for it, what is still to come, and what came above it in its days. `period`: the month in which the period starts that it counts in (periodOf). */
export interface PutMonth { due: string; period: number; agreedCents: number; inCents: number; missingCents: number; extraCents: number }
/** What counts on a day of its own: above the agreed amount, taken out (below zero), only for this person, and what of that went back (below zero). */
export interface PutEntry { day: string; cents: number }
export interface PutIn { months: PutMonth[]; entries: PutEntry[]; /** What still has to go back, by payment. */ open: { id: number; cents: number }[] }

const DAYS = paidWindowDays('monthly');
const HALF_MONTH = 15;
/** The last due day up to and including `day`, and the one after a due day (`n` months on). */
export const dueUpTo = (dueDay: number, day: string): string => { const [y, m] = day.split('-').map(Number), here = monthlyOn(y, m, dueDay); return here <= day ? here : monthlyOn(y, m - 1, dueDay); };
export const dueAfter = (dueDay: number, due: string, n = 1): string => { const [y, m] = due.split('-').map(Number); return monthlyOn(y, m + n, dueDay); };
const firstFrom = (dueDay: number, day: string): string => { const due = dueUpTo(dueDay, day); return due < day ? dueAfter(dueDay, due) : due; };
const monthNo = (day: string): number => { const [y, m] = day.split('-').map(Number); return y * 12 + m; };
/**
 * The period that a due day counts in, by the month in which that period starts: its own month when it lies on the payday or after it, else the one before. By the numbers of the month and never by the
 * days themselves, so that each period has exactly one: not two when the salary came early (R-2), nor one too few in February when both lie at the end of the month (E-4).
 */
const periodOf = (payday: number | null, due: string, dueDay: number): number => monthNo(due) - (payday != null && dueDay < payday ? 1 : 0);
/** The same number of a period. */
const numberOf = (payday: number | null, cycle: Pick<Cycle, 'start'>): number => monthNo(onPayday(payday, cycle).start);

interface Due { day: string; cents: number; dueDay: number }
/**
 * The due days from the last one up to `from` until after `to`, each with the amount and the day of its own time. Where the day of the month changes, the first of the new ones is more than half a month after
 * the last of the old: who put in on the 20th and says on the 22nd that it will be the 25th does not do so again three days later.
 */
function duesOf(terms: Terms, from: string, to: string): Due[] {
  const { amounts } = terms, at = (day: string) => amounts.filter((a) => a.from <= day).at(-1) ?? amounts[0];
  const start = at(from).dueDay, out: Due[] = [];
  for (let day: string | undefined = dueUpTo(start, from); day != null; ) {
    const { cents, dueDay } = at(day);
    out.push({ day, cents, dueDay });
    if (day > to) break;
    const after = addDays(day, HALF_MONTH + 1);
    day = amounts.map((a, i) => ({ day: firstFrom(a.dueDay, i > 0 && a.from > after ? a.from : after), before: amounts[i + 1]?.from ?? '9999' })).find((x) => x.day < x.before)?.day;
  }
  return out;
}

function walk(f: PutInFacts, terms: Terms | null, to: string): PutIn & { extras: PutEntry[] } {
  const cycleOf = (day: string) => cycleForDay(f.payday, day, f.salaryDates);
  const samePeriod = (a: string, b: string) => cycleOf(a).start === cycleOf(b).start;
  // What was marked after its period had closed counts on the day it was marked: a closed period stays as it was seen (C8, D-2).
  const own = [...(f.own ?? [])].sort((a, b) => a.day.localeCompare(b.day) || a.id - b.id).map((o) => ({ ...o, open: o.cents, counts: cycleOf(o.day).end < o.marked ? o.marked : o.day }));
  const entries: PutEntry[] = own.map((o) => ({ day: o.counts, cents: o.cents }));
  const outs: PutEntry[] = [], extras: PutEntry[] = [];
  // On one day what was taken out first, then the largest that was put in: the month's own transfer before an extra.
  const transfers = f.transfers.filter((t) => f.until == null || t.day < f.until).sort((a, b) => a.day.localeCompare(b.day) || Number(a.cents > 0) - Number(b.cents > 0) || b.cents - a.cents || a.id - b.id);

  const days = [f.since, ...transfers.map((t) => t.day)].sort();
  const dues = terms ? duesOf(terms, days[0], addDays([to, days[days.length - 1]].sort()[1], EARLY_DAYS + 2 * DAYS)).filter((d) => f.until == null || d.day < f.until) : [];
  /** The due day in whose days `day` falls: they begin a week before it (paidWindow.ts billOpens) and end where those of the next one begin. */
  const monthOf = (day: string): number => { const last = addDays(day, DAYS); let i = dues.length - 1; while (i >= 0 && dues[i].day > last) i--; return i; };
  const put = dues.map(() => 0), over = f.until == null ? null : numberOf(f.payday, cycleOf(f.until));
  /** The owner said that nothing more comes for it, or the account is not joint any more and its period is not closed (E-3). */
  const done = (i: number) => !!f.skipped?.includes(dues[i].day) || (over != null && periodOf(f.payday, dues[i].day, dues[i].dueDay) >= over);
  const missing = (i: number): number => (dues[i] && !done(i) ? dues[i].cents - put[i] : 0);
  // The first month that counts: the first with its due day from the mark on, or an earlier one that something was put in for (R-3).
  let first = dues.findIndex((d) => d.day >= f.since);
  if (first < 0) first = dues.length;
  /** Puts as much of it towards a month as fits there; what is left. */
  const fill = (i: number, cents: number): number => {
    const take = Math.min(cents, dues[i].cents - put[i]);
    if (take <= 0) return cents;
    put[i] += take;
    first = Math.min(first, i);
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

  for (const t of transfers) {
    if (t.cents < 0) {
      const extra = extras.findIndex((e) => e.cents === -t.cents && samePeriod(e.day, t.day)); // an extra that is taken out again: neither happened
      if (extra >= 0) extras.splice(extra, 1); else outs.push({ day: t.day, cents: -t.cents });
      continue;
    }
    const i = monthOf(t.day);
    let left = t.cents;
    if (i < 0 || left !== dues[i].cents || put[i] > 0) { // the month's own transfer is that before anything else, never money that comes back (M-4)
      const out = outs.findIndex((o) => o.cents === left && samePeriod(o.day, t.day));
      if (out >= 0) { outs.splice(out, 1); continue; }
      left = back(exactly(left, t.day), left, t.day);
    }
    if (i >= 0) {
      left = fill(i, left);
      // What it has left can be the month before, that was late, or the next one, that comes early (R-1): when all that is missing there is in it (E-1). The rest, and what is less than that, counts on its day.
      const covers = (j: number) => missing(j) > 0 && left >= missing(j);
      if (i - 1 >= first && covers(i - 1)) left = fill(i - 1, left);
      if (dues[i + 1] && t.day >= addDays(billOpens(dues[i + 1].day, 'monthly'), -EARLY_DAYS) && covers(i + 1)) left = fill(i + 1, left);
    }
    left = back(known(t.day), left, t.day);
    if (left > 0) left = back(exactly(left, t.day), left, t.day);
    if (left > 0) extras.push({ day: t.day, cents: left });
  }

  const months = dues.flatMap(({ day, dueDay }, i): PutMonth[] => {
    if (i < first || (day > to && put[i] === 0)) return [];
    const inCents = put[i], missingCents = missing(i);
    return [{ due: day, period: periodOf(f.payday, day, dueDay), agreedCents: inCents + missingCents, inCents, missingCents, extraCents: extras.filter((e) => monthOf(e.day) === i).reduce((a, e) => a + e.cents, 0) }];
  });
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
 * deposit does not become the usual. Of the three months before only, and nothing before there are two: a single 300 is not 300 a month (M-5). Each month goes by what was known a week after the one
 * before it, so that what comes later moves nothing behind us (E-2). Null when there is nothing to go by.
 */
export function likelyTerms(put: readonly PutEntry[]): Terms | null {
  const rows = put.filter((p) => p.cents > 0).sort((a, b) => a.day.localeCompare(b.day));
  if (!rows.length) return null;
  const last = rows[rows.length - 1].day;
  let dueDay = usualPutDay(rows.filter((p) => p.day.slice(0, 7) === rows[0].day.slice(0, 7)))!, due = dueUpTo(dueDay, addDays(rows[0].day, DAYS));
  const amounts = [{ from: due, cents: 0, dueDay }], sums: (number | null)[] = [];
  while (due <= dueAfter(dueDay, last, 4)) {
    const seen = addDays(due, DAYS);
    dueDay = usualPutDay(rows.filter((p) => p.day <= seen)) ?? dueDay;
    const next = firstFrom(dueDay, addDays(due, HALF_MONTH + 1)), mine = rows.filter((p) => { const day = addDays(p.day, DAYS); return day >= due && day < next; });
    sums.unshift(mine.length ? mine.reduce((a, p) => a + p.cents, 0) : null);
    const [a, b] = sums.slice(0, 3).filter((c): c is number => c != null);
    amounts.push({ from: addDays(due, 1), cents: b == null ? 0 : Math.min(a, b), dueDay });
    due = next;
  }
  return amounts.some((a) => a.cents > 0) ? { amounts } : null;
}

/** Which money was for which month, up to the due day `to`. Without terms they are likelyTerms, from what is no money that goes back. */
export function putIn(f: PutInFacts, to: string): PutIn {
  const bare = f.terms ? null : walk(f, null, to), terms = f.terms ?? likelyTerms(bare!.extras);
  const { extras: _extras, ...p } = terms ? walk(f, terms, to) : bare!;
  return p;
}

/** What counts for this person in one period: the agreed amount of its due day, and what counts on a day in it. */
export function countedIn(p: PutIn, payday: number | null, cycle: Pick<Cycle, 'start' | 'end'>): number {
  const n = numberOf(payday, cycle);
  return p.months.reduce((a, m) => (m.period === n ? a + m.agreedCents : a), 0) + p.entries.reduce((a, e) => (e.day >= cycle.start && e.day <= cycle.end ? a + e.cents : a), 0);
}
