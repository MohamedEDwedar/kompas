import { addDays, daysBetween, toIso } from '@/lib/dateMath';

// Recurring detection (phone spec §10.3): group by merchant key, debits and credits apart; ≥ 3 occurrences;
// the median gap decides the cadence (26–34 monthly, 84–98 quarterly, 350–380 yearly, or monthly with one
// skipped month); amounts stable within 15 % for ≥ 80 % of occurrences, or the last three stable among
// themselves (a step change, e.g. a new energy contract). Pure: plain rows in, candidates out.
export interface TxLite { merchantKey: string; displayName: string; bookingDate: string; amountCents: number; categoryId: number | null }
export type Cadence = 'monthly' | 'quarterly' | 'yearly';
export interface Candidate {
  kind: 'commitment' | 'income';
  merchantKey: string;
  displayName: string;
  cadence: Cadence;
  medianAmountCents: number; // positive; for step changes the median of the last 3
  typicalDay: number; // 1–31
  typicalMonth: number | null; // yearly only, 1–12
  occurrences: number;
  firstSeen: string;
  lastSeen: string;
  seen: string[]; // ISO dates, newest first
  confidence: number; // 0–1; ≥ 0.8 is "hoge zekerheid"
  suggestedCategoryId: number | null;
  role: 'primary-income' | 'vakantiegeld' | '13e-maand' | null;
  // H1 (Jev everywhere): what TypeSafe Jev said the candidate is, when a key is set (services/recurring).
  jev?: { kind: string; kindConfidence: number; contractual: number | null };
}

/** What is known for sure about an income (Jev's kind at ≥ 0.80); null leaves it to the month rules. */
export type KnownIncome = 'salary' | 'vakantiegeld' | '13e-maand' | 'other';

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};
const dayOf = (iso: string) => Number(iso.slice(8, 10));
const monthOf = (iso: string) => Number(iso.slice(5, 7));
const isMonthlyGap = (g: number) => g >= 26 && g <= 34;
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
    const k = `${t.amountCents < 0 ? 'd' : 'c'}:${t.merchantKey}`;
    const g = groups.get(k);
    if (g) g.push(t);
    else groups.set(k, [t]);
  }
  const out: Candidate[] = [];
  for (const [k, g] of groups) {
    if (g.length < 3) continue;
    const sorted = [...g].sort((a, b) => a.bookingDate.localeCompare(b.bookingDate));
    const dates = sorted.map((t) => t.bookingDate);
    const cadence = cadenceOf(dates);
    if (!cadence) continue;
    const amt = amountOf(sorted.map((t) => Math.abs(t.amountCents)));
    if (!amt) continue;
    const confidence = Math.min(1, 0.5 + 0.1 * Math.min(g.length - 3, 3) + (amt.stableShare >= 0.8 ? 0.2 : 0));
    // The category most of its rows carry (ties: the newest row's).
    const counts = new Map<number, number>();
    for (const t of sorted) if (t.categoryId != null) counts.set(t.categoryId, (counts.get(t.categoryId) ?? 0) + 1);
    const suggestedCategoryId = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    out.push({
      kind: k[0] === 'd' ? 'commitment' : 'income',
      merchantKey: sorted[0].merchantKey,
      displayName: sorted[sorted.length - 1].displayName,
      cadence,
      medianAmountCents: amt.cents,
      typicalDay: median(dates.map(dayOf)),
      typicalMonth: cadence === 'yearly' ? monthOf(dates[dates.length - 1]) : null,
      occurrences: g.length,
      firstSeen: dates[0],
      lastSeen: dates[dates.length - 1],
      seen: [...dates].reverse(),
      confidence: Math.round(confidence * 100) / 100,
      suggestedCategoryId,
      role: null,
    });
  }
  assignRoles(out);
  return out;
}

/**
 * Income roles. The main income is the largest monthly income, among the known salaries when there are any, and
 * never one known to be something else; a known holiday allowance or 13th month takes that role whatever its month;
 * an income with nothing known follows the month rules (a yearly credit in May is holiday pay, in December the 13th
 * month). With nothing known at all this is the detector's own rule.
 */
export function assignRoles(cs: Candidate[], known: (c: Candidate) => KnownIncome | null = () => null): void {
  for (const c of cs) c.role = null;
  const monthly = cs.filter((c) => c.kind === 'income' && c.cadence === 'monthly' && (known(c) ?? 'salary') === 'salary');
  const salaries = monthly.filter((c) => known(c) === 'salary');
  const primary = [...(salaries.length ? salaries : monthly)].sort((a, b) => b.medianAmountCents - a.medianAmountCents)[0];
  if (primary) primary.role = 'primary-income';
  for (const c of cs) {
    if (c.kind !== 'income') continue;
    const k = known(c);
    if (k === 'vakantiegeld' || k === '13e-maand') c.role = k;
    else if (k === null && c.cadence === 'yearly') c.role = c.typicalMonth === 5 ? 'vakantiegeld' : c.typicalMonth === 12 ? '13e-maand' : null;
  }
}

// The next occurrence on or after today: one cadence step after the last one seen, repeated until it is not past.
export function nextExpected(c: Pick<Candidate, 'cadence' | 'typicalDay' | 'typicalMonth' | 'lastSeen'>, now: Date): string {
  const step = { monthly: 1, quarterly: 3, yearly: 12 }[c.cadence];
  let y = Number(c.lastSeen.slice(0, 4));
  let m = Number(c.lastSeen.slice(5, 7));
  const today = toIso(now);
  for (let i = 0; i < 60; i++) {
    m += step;
    while (m > 12) { m -= 12; y += 1; }
    const last = new Date(y, m, 0).getDate();
    const d = `${y}-${String(m).padStart(2, '0')}-${String(Math.min(c.typicalDay, last)).padStart(2, '0')}`;
    if (d >= today) return d;
  }
  return addDays(today, 30);
}
