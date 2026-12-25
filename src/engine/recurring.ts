import { daysBetween } from '@/lib/dateMath';
import { median } from '@/lib/stats';

// Recurring detection (phone spec §10.3): group by merchant key, debits and credits apart; ≥ 3 occurrences;
// the median gap decides the cadence (24–36 monthly, 84–98 quarterly, 350–380 yearly, or monthly with one
// skipped month); amounts stable within 15 % for ≥ 80 % of occurrences, or the last three stable among
// themselves (a step change, e.g. a new energy contract). A payee paid by account (an `iban:` key: direct debits and
// transfers, never a shop's card payments) and an income also count when (Oct 2026, the owner's own statements) a
// mid-month extra invoice sits between the monthly debits, two charges fall on one day each month (their total is the
// cost), or the monthly debit's amount moves (a settlement month; proposed with less confidence). Pure: plain rows in,
// candidates out.
export interface TxLite {
  merchantKey: string; displayName: string; bookingDate: string; amountCents: number; categoryId: number | null;
  joint?: OnJoint; toJoint?: boolean;
}
/** Of a joint account (C8): one that counts in Left to spend, or one that stands aside. What it pays and what the owner's own accounts pay are looked at apart. */
export type OnJoint = 'counts' | 'aside';
export type Cadence = 'monthly' | 'quarterly' | 'yearly';
export interface Candidate {
  kind: 'commitment' | 'income';
  merchantKey: string;
  displayName: string;
  cadence: Cadence;
  medianAmountCents: number; // positive; for step changes the median of the last 3
  typicalDay: number; // 1–31
  typicalMonth: number | null; // 1–12, quarterly (any month of the series) and yearly only; null also when a cost's last payment is off its usual day (dueMonthOf)
  occurrences: number;
  firstSeen: string;
  lastSeen: string;
  seen: string[]; // ISO dates, newest first
  confidence: number; // 0–1; ≥ 0.8 is "hoge zekerheid"
  suggestedCategoryId: number | null;
  role: 'primary-income' | 'vakantiegeld' | '13e-maand' | null; // not a category key
  // H1 (Jev everywhere): what TypeSafe Jev said the candidate is, when a key is set (services/recurring).
  jev?: { kind: string; kindConfidence: number; contract: string | null; contractConfidence: number | null };
  joint?: OnJoint; // it is paid from a joint account, or comes in on one
  toJoint?: boolean; // it is what the owner puts on a joint account
}

/** One candidate among all: what was deleted or edited, and what the classifier said, is kept by it. The same firm on a joint account is another one. */
export const candidateId = (c: Pick<Candidate, 'kind' | 'merchantKey' | 'joint'>): string => `${c.joint ? 'joint.' : ''}${c.kind}:${c.merchantKey}`;

/** What is known for sure about an income (Jev's kind at ≥ 0.80); null leaves it to the month rules. */
export type KnownIncome = 'salary' | 'vakantiegeld' | '13e-maand' | 'other'; // not a category key

const dayOf = (iso: string) => Number(iso.slice(8, 10));
const monthOf = (iso: string) => Number(iso.slice(5, 7));
/**
 * The month a quarterly or yearly cost falls due: that of its last payment, or the one next to it when that payment slipped over the month's end
 * (23 days or more from the due day). With 8 to 22 days between them the two are not of one bill: no month, until the owner picks one, rather than a
 * wrong one the app asks about ("did not come through. Cancelled?"). Migration 0045 has the same rule in SQL (dueMonthRule.test.ts compares them).
 */
export function dueMonthOf(dueDay: number | null, lastPaid: string): number | null {
  const month = monthOf(lastPaid);
  const apart = dayOf(lastPaid) - (dueDay ?? dayOf(lastPaid));
  if (Math.abs(apart) <= 7) return month;
  if (Math.abs(apart) <= 22) return null;
  return apart > 0 ? (month % 12) + 1 : ((month + 10) % 12) + 1;
}

/** Every date is near a month's end (from the 24th, or up to the 7th of the next month), with some on both sides of it. */
export function aroundMonthEnd(dates: string[]): boolean {
  const days = dates.map(dayOf);
  return days.some((d) => d >= 24) && days.some((d) => d <= 7) && days.every((d) => d >= 24 || d <= 7);
}

/**
 * The usual day of the month of a series: the median, but around a month's end that would be a day in the middle of the month on which
 * nothing was ever booked (2, 2, 30, 31: the 16th). There 30, 31, 1 and 2 are neighbours, counted on from 31. A fixed cost has the middle
 * one. For an income it is the day that leaves the fewest salaries out: a period follows a salary up to three days early, never late
 * (cycle.ts), so of the days from the middle up to three later it is the one with the most salaries on it or up to three days before it,
 * and the earliest of equals. One salary that comes late does not move it. A yearly series has a month: its day is one booked in that month.
 */
export function typicalDay(dates: string[], kind: Candidate['kind'], month: number | null = null): number {
  if (!aroundMonthEnd(dates)) return median(dates.map(dayOf));
  const inMonth = dates.filter((d) => monthOf(d) === month).map(dayOf);
  if (inMonth.length) return median(inMonth);
  const days = dates.map(dayOf).map((d) => (d <= 7 ? d + 31 : d));
  let day = median(days);
  if (kind === 'income') {
    const followed = (x: number) => days.filter((d) => d <= x && d >= x - 3).length;
    for (const x of [day + 1, day + 2, day + 3]) if (followed(x) > followed(day)) day = x;
  }
  return day > 31 ? day - 31 : day;
}

/**
 * The usual day of a series (its dates in any order) and, for a quarterly or yearly one, the month it falls due. The day comes first, because the
 * month depends on it: a bill of the 1st booked on 31 October is November's. An income is never asked about and would count in no period without a
 * month, so it keeps that of its last payment.
 */
export function usualDue(dates: string[], kind: Candidate['kind'], cadence: Cadence): { day: number; month: number | null } {
  const last = dates.reduce((a, b) => (b > a ? b : a));
  const day = typicalDay(dates, kind, cadence === 'yearly' ? monthOf(last) : null);
  return { day, month: cadence === 'monthly' ? null : kind === 'income' ? monthOf(last) : dueMonthOf(day, last) };
}

const isMonthlyGap = (g: number) => g >= 24 && g <= 36;
const isSkippedGap = (g: number) => g >= 55 && g <= 65;

function cadenceOf(dates: string[]): Cadence | null {
  const gaps = dates.slice(1).map((d, i) => daysBetween(dates[i], d));
  const g = median(gaps);
  if (isMonthlyGap(g)) return 'monthly';
  if (g >= 84 && g <= 98) return 'quarterly';
  if (g >= 350 && g <= 380) return 'yearly';
  const d0 = median(dates.map(dayOf));
  const sameDay = dates.every((d) => Math.abs(dayOf(d) - d0) <= 3);
  if (sameDay && gaps.filter(isSkippedGap).length <= 1 && gaps.every((x) => isMonthlyGap(x) || isSkippedGap(x))) return 'monthly';
  return null;
}

// One merchant's rows (date order) → the series that recurs, or null. Strict: the rows as they are. `byAccount` (a payee
// paid by account, or an income) also tries: the rows on the usual day of the month only (an extra invoice mid-month
// left out); each month's total when its charges fall on one day; and a strictly monthly series whose amount moves,
// at the recent amount (`loose`).
function seriesOf(rows: TxLite[], byAccount: boolean): { sorted: TxLite[]; cadence: Cadence; amt: { cents: number; stableShare: number }; loose: boolean } | null {
  const strict = (r: TxLite[]) => {
    if (r.length < 3) return null;
    const cadence = cadenceOf(r.map((t) => t.bookingDate));
    const amt = cadence && amountOf(r.map((t) => Math.abs(t.amountCents)));
    return cadence && amt ? { sorted: r, cadence, amt, loose: false } : null;
  };
  const hit = strict(rows);
  if (hit || !byAccount) return hit;
  const day = median(rows.map((t) => dayOf(t.bookingDate)));
  const usual = rows.filter((t) => Math.abs(dayOf(t.bookingDate) - day) <= 4);
  const months = new Map<string, TxLite[]>();
  for (const t of usual) months.set(t.bookingDate.slice(0, 7), [...(months.get(t.bookingDate.slice(0, 7)) ?? []), t]);
  const sameDay = [...months.values()].every((m) => Math.max(...m.map((t) => dayOf(t.bookingDate))) - Math.min(...m.map((t) => dayOf(t.bookingDate))) <= 3);
  const totals = sameDay ? [...months.values()].map((m) => ({ ...m[0], amountCents: m.reduce((n, t) => n + t.amountCents, 0) })) : usual;
  const tried = strict(usual) ?? (totals.length < usual.length ? strict(totals) : null);
  if (tried) return tried;
  // A strictly monthly debit on its usual day whose amount moves: four or more months, every gap a month.
  const dates = totals.map((t) => t.bookingDate);
  const gaps = dates.slice(1).map((d, i) => daysBetween(dates[i], d));
  if (totals.length < 4 || !gaps.every(isMonthlyGap)) return null;
  return { sorted: totals, cadence: 'monthly', amt: { cents: median(totals.slice(-3).map((t) => Math.abs(t.amountCents))), stableShare: 0 }, loose: true };
}

// Absolute amounts in date order.
function amountOf(abs: number[]): { cents: number; stableShare: number } | null {
  const m = median(abs);
  const share = abs.filter((a) => Math.abs(a - m) / m <= 0.15).length / abs.length;
  if (share >= 0.8) return { cents: m, stableShare: share };
  const last3 = abs.slice(-3);
  const m3 = median(last3);
  if (last3.length === 3 && last3.every((a) => Math.abs(a - m3) / m3 <= 0.15)) return { cents: m3, stableShare: share };
  return null;
}

export function detectRecurring(txs: TxLite[], _now: Date): Candidate[] {
  const groups = new Map<string, TxLite[]>();
  for (const t of txs) {
    if (!t.merchantKey || t.amountCents === 0) continue;
    const k = `${t.amountCents < 0 ? 'd' : 'c'}:${t.joint ? 'j' : 'o'}:${t.merchantKey}`;
    const g = groups.get(k);
    if (g) g.push(t);
    else groups.set(k, [t]);
  }
  const out: Candidate[] = [];
  for (const [k, g] of groups) {
    if (g.length < 3) continue;
    const all = [...g].sort((a, b) => a.bookingDate.localeCompare(b.bookingDate));
    const found = seriesOf(all, k[0] === 'c' || all[0].merchantKey.startsWith('iban:'));
    if (!found) continue;
    const { sorted, cadence, amt, loose } = found;
    const dates = sorted.map((t) => t.bookingDate);
    const kind = k[0] === 'd' ? 'commitment' : 'income';
    const { day, month } = usualDue(dates, kind, cadence);
    const confidence = loose ? 0.5 : Math.min(1, 0.5 + 0.1 * Math.min(sorted.length - 3, 3) + (amt.stableShare >= 0.8 ? 0.2 : 0));
    // The category most of its rows carry (ties: the newest row's).
    const counts = new Map<number, number>();
    for (const t of sorted) if (t.categoryId != null) counts.set(t.categoryId, (counts.get(t.categoryId) ?? 0) + 1);
    const suggestedCategoryId = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    out.push({
      kind,
      merchantKey: sorted[0].merchantKey,
      displayName: sorted[sorted.length - 1].displayName,
      cadence,
      medianAmountCents: amt.cents,
      typicalDay: day,
      typicalMonth: month,
      occurrences: sorted.length,
      firstSeen: dates[0],
      lastSeen: dates[dates.length - 1],
      seen: [...dates].reverse(),
      confidence: Math.round(confidence * 100) / 100,
      suggestedCategoryId,
      role: null,
      ...(sorted[0].joint && { joint: sorted[0].joint }),
      ...(sorted[0].toJoint && { toJoint: true }),
    });
  }
  assignRoles(out);
  return out;
}

/**
 * Income roles. The main income is the largest monthly income, among the known salaries when there are any, and
 * never one known to be something else; a known holiday allowance or 13th month takes that role whatever its month;
 * an income with nothing known follows the month rules (a yearly credit in May is holiday pay, in December the 13th
 * month). With nothing known at all this is the detector's own rule. What comes in on a joint account that stands aside is never the main income: the period would follow the partner's salary.
 */
export function assignRoles(cs: Candidate[], known: (c: Candidate) => KnownIncome | null = () => null): void {
  for (const c of cs) c.role = null;
  const monthly = cs.filter((c) => c.kind === 'income' && c.cadence === 'monthly' && c.joint !== 'aside' && (known(c) ?? 'salary') === 'salary');
  const salaries = monthly.filter((c) => known(c) === 'salary');
  const primary = [...(salaries.length ? salaries : monthly)].sort((a, b) => b.medianAmountCents - a.medianAmountCents)[0];
  if (primary) primary.role = 'primary-income';
  for (const c of cs) {
    if (c.kind !== 'income') continue;
    const k = known(c);
    if (k === 'vakantiegeld' || k === '13e-maand') c.role = k; // not a category key
    else if (k === null && c.cadence === 'yearly') c.role = c.typicalMonth === 5 ? 'vakantiegeld' : c.typicalMonth === 12 ? '13e-maand' : null; // not a category key
  }
}
