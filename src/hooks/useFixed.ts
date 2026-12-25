import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { fixedViewOf, listCommitmentDetails, listEndingCommitments, paidDatesInCycle, type CommitmentDetailRow, type FixedDueAndPaid } from '@/data/repos/commitments';
import { t, tr, trStored } from '@/i18n';
import { contractEnded, contractSwitch, endsOn, expectedOn, fixedSummary, notSeenPeriods, paidOn, perMonthNoticeBy, setAsideMonthly, yearlyInMonth } from '@/i18n/compose';
import { contractStatus, DEFAULT_NOTICE_DAYS, noticeDeadline, switchWindow, type FixedType } from '@/engine/fixedContract';
import { formatCents } from '@/lib/money';
import { addDays, amsterdamDay, formatDay, MONTH_NAMES } from '@/lib/dates';
import { daysBetween } from '@/lib/dateMath';
import { cycleFor, type Cycle } from '@/engine/cycle';
import { cycleQuantities, dueDate, reserveOf, type CommitmentRow } from '@/engine/budget';
import { occurrenceFrom } from '@/engine/occurrence';
import { loadCycleInputs, currentCycle } from '@/data/repos/engineInputs';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';

export interface FixedRow {
  id: number;
  label: string;
  amountCents: number;
  day: number | null; // dueDay for a monthly row (feeds cadenceLabel); null otherwise
  cadenceLabel: string;
  status: { text: string; tone: 'ink-2' | 'tight' };
  /** The amount is 0 because none was seen (a contract moved here): the row says "amount unknown · Edit". */
  amountUnknown: boolean;
  /** Only the end-date list: what the fixed cost is, for its tile. */
  type?: FixedType | null;
  categoryKey?: string;
  /** Shared with the household: your part (amountCents stays the whole bill) and who it is shared with, for the marker. */
  share?: { cents: number; name: string; hue: string; /** Members it is shared with: the marker names one, and counts from three members up. */ others: number };
}

export interface FixedGroup {
  categoryKey: string;
  title: string;
  rows: FixedRow[];
}

export interface FixedModel {
  summary: string;
  groups: FixedGroup[];
  /** The "With an end date" list: nearest notice deadline first. */
  ending: FixedRow[];
  /** The "Yearly and quarterly" list: every cost that is not monthly, the next due month first, with what is set aside for it. */
  yearly: FixedRow[];
  yearlySummary: string;
}

// The repo's own row shape (task-5-fix1.md ruling R1) — reused as-is by both the hook and the test
// fixture view (src/hooks/__tests__/views.ts), so the two can't quietly diverge again.
export type CommitmentDetail = CommitmentDetailRow;

export interface FixedInput {
  now: Date;
  lang: Lang;
  demo: boolean;
  payday: number;
  salaryDates?: string[]; // the early-salary snap, as the hook's cycle used it
  commitments: CommitmentDetail[];
  /** The end-date list as the repo orders it (listEndingCommitments). */
  ending?: CommitmentDetail[];
  due: FixedDueAndPaid;
  // Real data: the debit day of each paid cost, and the day each cost is due (a monthly one in this cycle, another one next: nextDueOf). The demo's status reads neither.
  paidDays?: Record<number, string>;
  dueDays?: Record<number, string | null>;
  /** What each quarterly or yearly cost sets aside in this cycle: your part of a shared one, 0 for one whose contract is over. Not given: from the cost itself. */
  reserves?: Record<number, number>;
  /** What the engine sets aside in this cycle in all, Today's own term: the heading of the yearly list. Not given: the sum of the rows. */
  setAsideCents?: number;
}

/** The engine's row of a fixed cost as the Fixed pages read it (the whole cost, also of a shared one). */
export const costOf = (c: CommitmentDetail): CommitmentRow => ({
  id: c.id, label: c.label, amountCents: c.amountCents, cadence: c.cadence, dueDay: c.dueDay, dueMonth: c.dueMonth ?? null, categoryKey: c.categoryKey,
  startDate: c.startDate, endDate: c.endDate, noticeDays: c.noticeDays, reserveCents: c.reserveCents ?? null,
});

/** When a quarterly or yearly cost is due next: the day in this period while it is not paid, else the first one after it or from today on. Null without a month, or after its end. */
export function nextDueOf(c: CommitmentRow, cycle: Cycle, today: string, paid: boolean): string | null {
  const now = dueDate(c, cycle);
  return now && !paid ? now : occurrenceFrom(c, now ? addDays(now, 1) : today, 1);
}

// PlanFixed's sections, in the prototype's own order (prototype/parts/3-scan-plan.html:113-131) — not
// derivable from category id (10=abonnementen, 11=wonen, 12=verzekeringen would sort abonnementen first).
const GROUP_ORDER: string[] = [CATEGORY_KEY.housing, CATEGORY_KEY.insurance, CATEGORY_KEY.subscriptions];
const OTHER_GROUP = 'other-fixed'; // not a category key: the group of every other category

function cycleMonthsBetween(startA: string, startB: string): number {
  const [ay, am] = startA.split('-').map(Number);
  const [by, bm] = startB.split('-').map(Number);
  return (by - ay) * 12 + (bm - am);
}

function missedPeriods(lastSeen: string, now: Date, payday: number, salaryDates?: string[]): number {
  return Math.max(0, cycleMonthsBetween(cycleFor(payday, isoToLocalDate(lastSeen), salaryDates).start, cycleFor(payday, now, salaryDates).start));
}

// An interval at its longest and the 14 days such a bill may be late (engine/paidWindow.ts).
const STOPPED_AFTER_DAYS = { quarterly: 106, yearly: 380 } as const;
/**
 * For how many periods a quarterly or yearly bill that has stopped was not seen. Null while it may still come, for a contract that is over, and for a cost the
 * bank has never shown. It is still set aside for, so the owner must see it: only they know whether it is over. A linked debit counts as seen: the detector notes a
 * day only for a series it recognises, and a bill marked by hand or billed by use may be none.
 */
export function periodsNotSeen(c: CommitmentDetail, now: Date, payday: number, salaryDates?: string[]): number | null {
  const today = amsterdamDay(now);
  const seen = [c.lastSeenIso ?? '', c.lastDebitIso ?? ''].sort()[1];
  if (c.cadence === 'monthly' || !seen || (c.endDate && c.endDate < today) || daysBetween(seen, today) <= STOPPED_AFTER_DAYS[c.cadence]) return null;
  return missedPeriods(seen, now, payday, salaryDates);
}

/**
 * PlanFixed is entirely static markup in the prototype (no renderFixed() JS function) — its per-row
 * status label is reverse engineered:
 * - A monthly commitment's own due day vs "today"'s day-of-month reproduces all 10 visible rows exactly
 *   (dueDay <= today -> betaald <day>, dueDay > today -> verwacht <day>).
 * - The one non-monthly row shown (Gemeente, quarterly) instead reads "N periodes niet gezien" — task-5-fix1.md
 *   ruling R2 requires this come from missed CYCLES, not the candidate's raw detection seen-count (which
 *   is a different number, 2, that only coincidentally matches Gemeente's case): the number of monthly
 *   payday cycles between the cycle containing `lastSeenIso` and the current cycle. For Gemeente
 *   (lastSeen 1 Jul, cycle "24 Jun-23 Jul") against "now" (13 Sep, cycle "24 Aug-23 Sep") that is 2 —
 *   the "24 Jul-23 Aug" and "24 Aug-23 Sep" cycles, neither of which has seen it again.
 * Real data says so only of a quarterly or yearly cost that stopped (periodsNotSeen): of the others it would all year. They say when the next one is due, or when it was paid.
 * Composer arguments are Dutch-source (formatDay(iso, 'en')) per the composer contract (task-5-fix1.md
 * ruling R3) — passing an already-localised label double-translates for en/ar.
 */
function commitmentStatus(c: CommitmentDetail, i: FixedInput): FixedRow['status'] {
  const { now, payday, lang, salaryDates } = i;
  if (i.demo && c.cadence !== 'monthly' && c.lastSeenIso) return { text: notSeenPeriods(missedPeriods(c.lastSeenIso, now, payday, salaryDates), lang), tone: 'tight' };
  if (!i.demo) {
    // Real data: paid only when a debit is linked to it in this cycle; otherwise expected on the engine's due day.
    const paid = i.paidDays?.[c.id];
    if (paid) return { text: paidOn(formatDay(paid, 'en'), lang), tone: 'ink-2' };
    const notSeen = periodsNotSeen(c, now, payday, salaryDates);
    if (notSeen != null) return { text: notSeenPeriods(notSeen, lang), tone: 'tight' };
    const due = i.dueDays?.[c.id];
    return { text: due ? expectedOn(formatDay(due, 'en'), lang) : '', tone: 'ink-2' };
  }
  const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(c.dueDay).padStart(2, '0')}`;
  const label = formatDay(iso, 'en');
  return c.dueDay <= now.getDate() ? { text: paidOn(label, lang), tone: 'ink-2' } : { text: expectedOn(label, lang), tone: 'ink-2' };
}

// Parses a bare 'YYYY-MM-DD' as a local-midnight Date, not `new Date(iso)`'s UTC midnight — avoids a
// timezone shift moving the date a day either way (task-5-fix1.md minor: "date parsing local").
function isoToLocalDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

const CADENCE_ID: Record<CommitmentDetail['cadence'], string> = { monthly: 'monthly-2', quarterly: 'quarterly-2', yearly: 'yearly-2' };

// PlanFixed's second line for a monthly row is the prototype's own literal "maandelijks, Ne"
// (3-scan-plan.html:115-130), one dictionary id per day — added via the design-change path for every day
// the markup actually uses (task-5-fix2.md ruling W2; the prototype's own EN build showed the untranslated
// Dutch ordinal for any day without one, a prototype defect fixed at the source, not papered over here).
//
// Kept as an explicit id-lookup Set rather than calling compose.ts's monthlyOnDay(day, lang) (task-5-
// fix3.md item 5): for a day IN this set the two are identical (monthlyOnDay's tr() finds the same exact-
// match dictionary entry this does), but for a day OUTSIDE it — any real, non-demo due day — monthlyOnDay
// falls through tr()'s pattern rule and reproduces the exact prototype defect W2 just fixed (a translated
// "monthly" with the Dutch ordinal suffix still attached, e.g. "monthly, 5e"). This Set's own fallback
// (below) instead drops to the bare, fully-translated cadence word — no day, but never half-Dutch. A real
// day-suffix pattern rule for arbitrary days is Phase 1 work (ruling AA, same class as the other non-demo
// composers).
const MONTHLY_DAY_ID: Record<number, string> = { 1: 'monthly-1st', 3: 'monthly-3rd', 6: 'monthly-6th', 9: 'monthly-9th', 10: 'monthly-10th', 15: 'monthly-15th', 24: 'monthly-24th', 28: 'monthly-28th' };
function cadenceLabel(c: CommitmentDetail, lang: Lang): string {
  if (c.cadence === 'monthly' && c.dueDay != null && MONTHLY_DAY_ID[c.dueDay]) return t(MONTHLY_DAY_ID[c.dueDay], lang);
  // ponytail: a monthly day outside the demo's own set has no dictionary literal — bare cadence word only.
  return t(CADENCE_ID[c.cadence], lang);
}

/** "yearly, July"; a quarterly cost, and a yearly one without a known month, only its cadence. */
export const cadenceInMonth = (c: CommitmentDetail, lang: Lang): string =>
  c.cadence === 'yearly' && c.dueMonth != null ? yearlyInMonth(MONTH_NAMES[c.dueMonth - 1], lang) : t(CADENCE_ID[c.cadence], lang);

// One row of the end-date list: what it costs and when notice is due, the switch window of a health insurance, or "amount unknown".
function endingRow(c: CommitmentDetail, i: FixedInput): FixedRow {
  const amount = c.amountCents > 0 ? formatCents(c.amountCents, { lang: i.lang, whole: true }) : null;
  const end = c.endDate!; // listEndingCommitments only returns costs that end
  const status = contractStatus({ endDate: end, noticeDays: c.noticeDays }, i.now);
  const day = (iso: string) => formatDay(iso, 'en'); // composer arguments are English source
  const window = switchWindow(c.type, i.now);
  const line = c.amountUnknown ? t('amount-unknown-edit', i.lang)
    : window ? contractSwitch(amount, day(window.from), day(window.to), i.lang)
    : status === 'ended' ? contractEnded(amount, day(end), i.lang)
    : perMonthNoticeBy(amount, day(noticeDeadline(end, c.noticeDays ?? DEFAULT_NOTICE_DAYS)), i.lang);
  const soon = status === 'expiring' || status === 'deadline_passed';
  return { id: c.id, label: trStored(c.label, i.lang), amountCents: c.amountCents, day: null, cadenceLabel: line, amountUnknown: c.amountUnknown, type: c.type, categoryKey: c.categoryKey, status: { text: soon ? endsOn(day(end), i.lang) : '', tone: soon ? 'tight' : 'ink-2' } };
}

export function buildFixed(i: FixedInput): FixedModel {
  // "€ 1.830 per maand · deze periode betaald € 680, nog € 1.150" is the demo's own literal prototype
  // text; a real cycle composes the same shape from its own due/paid split (task-5-fix2.md ruling W4).
  // The demo has no engine to read: with a shared cost its prototype literal (1.830 / paid 680 / 1.150 to go) loses the part the household carries.
  const kept = i.commitments.reduce((a, c) => a + (c.share ? c.amountCents - c.share.yourShareCents : 0), 0);
  const demoLit = { dueCents: 115000 - kept, paidCents: 68000 };
  const summary = i.demo && !kept
    ? t('eur-1-830-per-month-paid-eur-680-this-period-eur', i.lang)
    : (({ dueCents, paidCents }) => fixedSummary(
        formatCents(dueCents + paidCents, { lang: i.lang, whole: true }),
        formatCents(paidCents, { lang: i.lang, whole: true }),
        formatCents(dueCents, { lang: i.lang, whole: true }),
        i.lang,
      ))(i.demo ? demoLit : i.due);

  const visible = i.commitments.filter((c) => c.showInFixed);
  const rowOf = (c: CommitmentDetail): FixedRow => ({
    id: c.id,
    label: trStored(c.label, i.lang),
    amountCents: c.amountCents,
    day: c.cadence === 'monthly' ? c.dueDay : null,
    cadenceLabel: cadenceLabel(c, i.lang),
    amountUnknown: c.amountUnknown,
    status: c.amountUnknown ? { text: t('amount-unknown-edit', i.lang), tone: 'tight' } : commitmentStatus(c, i),
    ...(c.share && { share: { cents: c.share.yourShareCents, name: c.share.others[0]?.name ?? '', hue: c.share.others[0]?.color ?? 'brand', others: c.share.others.length } }),
  });
  const groups: FixedGroup[] = GROUP_ORDER.flatMap((key) => {
    const rows = visible.filter((c) => c.categoryKey === key);
    return rows.length ? [{ categoryKey: key, title: trStored(rows[0].categoryLabel, i.lang), rows: rows.map(rowOf) }] : [];
  });
  // Any fixed cost in another category (a lease, a union fee, a school cost) is listed last, so none is out of reach.
  const other = visible.filter((c) => !GROUP_ORDER.includes(c.categoryKey));
  if (other.length) groups.push({ categoryKey: OTHER_GROUP, title: t('other-fixed-costs', i.lang), rows: other.map(rowOf) });

  return { summary, groups, ending: (i.ending ?? []).map((c) => endingRow(c, i)), ...yearlyList(i, rowOf) };
}

// The "Yearly and quarterly" list (Screen/PlanFixed-Yearly): every cost that is not monthly, the hidden ones too, the next due day first, one that is over
// and one without a known month last. Under the amount what is set aside for it; one that sets nothing aside counts in full when it is due, so it keeps its status, and so
// does a bill that stopped.
function yearlyList(i: FixedInput, rowOf: (c: CommitmentDetail) => FixedRow): Pick<FixedModel, 'yearly' | 'yearlySummary'> {
  const today = amsterdamDay(i.now);
  const setAside = (cents: number) => setAsideMonthly(formatCents(cents, { lang: i.lang, whole: true }), i.lang);
  const costs = i.commitments.filter((c) => c.cadence !== 'monthly').map((c) => {
    const next = i.dueDays ? i.dueDays[c.id] ?? null : occurrenceFrom(costOf(c), today, 1);
    return { c, reserve: i.reserves?.[c.id] ?? reserveOf(costOf(c)), at: next ?? (c.dueMonth != null ? '9998' : '9999') };
  }).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  return {
    yearly: costs.map(({ c, reserve }): FixedRow => {
      const row = rowOf(c);
      const stopped = !i.demo && !i.paidDays?.[c.id] && periodsNotSeen(c, i.now, i.payday, i.salaryDates) != null;
      return { ...row, cadenceLabel: cadenceInMonth(c, i.lang), status: reserve > 0 && !c.amountUnknown && !stopped ? { text: setAside(reserve), tone: 'ink-2' } : row.status };
    }),
    yearlySummary: setAside(i.setAsideCents ?? costs.reduce((a, x) => a + x.reserve, 0)),
  };
}

export function useFixed() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.fixed, demo, state, lang], meta: FORMATTED,
    queryFn: async (): Promise<FixedModel> => {
      const db = getDb();
      const { cycle, payday: pd, salaryDates } = await currentCycle(db, now, { demo });
      const payday = pd ?? 1;
      const inputs = await loadCycleInputs(db, cycle);
      const q = cycleQuantities(inputs);
      const [commitments, paidDays, ending] = await Promise.all([listCommitmentDetails(db), paidDatesInCycle(db, cycle), listEndingCommitments(db, now)]);
      // An unconfirmed cost is not in the engine's inputs, nor is a shared one whose split changed in this period: placed by the same rule, with your share.
      const rows = commitments.map((c) => inputs.commitments.find((x) => x.id === c.id) ?? { ...costOf(c), ...(c.share && { amountCents: c.share.yourShareCents }) });
      const today = amsterdamDay(now);
      const open = (id: number) => q.remaining.find((r) => r.id === id)?.dueDate; // of two bills in one period the one still to pay
      const dueDays = Object.fromEntries(rows.map((r) => [r.id, r.cadence === 'monthly' ? open(r.id) ?? dueDate(r, cycle) : nextDueOf(r, cycle, today, !!paidDays[r.id])]));
      const reserves = Object.fromEntries(rows.map((r) => [r.id, reserveOf(r, cycle)]));
      return buildFixed({ now, lang, demo, payday, salaryDates, commitments, due: fixedViewOf(q), paidDays, dueDays, reserves, setAsideCents: q.setAsideCents, ending });
    },
  });
}
