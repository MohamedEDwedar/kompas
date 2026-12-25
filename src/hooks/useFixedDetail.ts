import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useQuery } from '@tanstack/react-query';
import { currentCycle } from '@/data/repos/engineInputs';
import { getDb } from '@/data/db';
import { getCommitmentPaidThisCycle, listCommitmentDetails } from '@/data/repos/commitments';
import { getCategorySeries } from '@/data/repos/analytics';
import { demoAnalytics } from '@/data/demo/analytics';
import { FIXED_DETAIL_HISTORY, FIXED_DETAIL_INITIALS } from '@/data/demo/fixedDetail';
import { t, tr, trStored } from '@/i18n';
import { commitmentMonthlyOnDay, dotLine, expectedOn, noLongerActiveQuestion, notSeenPeriods, paidOn, setInactive } from '@/i18n/compose';
import { initials } from '@/components/Avatar';
import { amsterdamDay, formatDay, monthName } from '@/lib/dates';
import { dueDates, reserveOf } from '@/engine/budget';
import { debitPays } from '@/engine/paidWindow';
import { occurrenceFrom } from '@/engine/occurrence';
import { contractStatus, DEFAULT_NOTICE_DAYS, healthInsuranceEnd, noticeDeadline, type FixedType } from '@/engine/fixedContract';
import { typeLabelId } from '@/i18n/fixedTypes';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import { cadenceInMonth, costOf, periodsNotSeen, type CommitmentDetail } from './useFixed';
import type { SplitCost } from '@/components/sheets/ShareSplit';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';

export interface FixedDetailHistoryRow {
  date: string;
  amountCents: number;
}

// The contract facts of a fixed cost; null when it has none of them (the section then offers to add them).
export interface FixedDetailContract {
  type: FixedType | null;
  typeLabel: string | null;
  provider: string | null;
  startDate: string | null;
  endDate: string | null;
  noticeBy: string | null;
  noticeDays: number | null;
  notes: string | null;
  status: 'monthly' | 'ok' | 'expiring' | 'deadline_passed' | 'ended';
}

export interface FixedDetailModel {
  label: string;
  initials: string;
  inactiveTitle: string;
  inactiveToast: string;
  provider: string;
  meta: string;
  amountCents: number;
  /** This period: paid, that a quarterly or yearly bill has stopped, or the day it is expected. Empty for a cost that is neither due nor paid in it: the row is not drawn. */
  status: { text: string; tone: 'fine' | 'tight' };
  categoryKey: string;
  categoryLabel: string;
  series: number[];
  seriesCaption: string;
  history: FixedDetailHistoryRow[];
  contract: FixedDetailContract | null;
  // Household sharing S2: null when there is nobody to share with; `shared` is set once the cost is split.
  household: null | { shared: { shareId: string; yourShareCents: number; ratio: string; others: { name: string; hue: string }[] } | null; cost: SplitCost | null };
  /** Only a quarterly or yearly cost. `dueMonth` null: not known. `calculated`: what is set aside is its share of the amount, not a figure the owner typed. */
  yearly?: { dueMonth: string | null; reserveCents: number; calculated: boolean };
  /** Only a quarterly or yearly cost: whether the bank has shown a payment of it (else there is no History and no Seen). */
  bankSeen?: boolean;
  // The "Bewerken" sheet's props (CandidateEdit; Dutch-source name/category, it tr()s them itself).
  candidate: { name: string; amountCents: number; cadence: 'monthly' | 'quarterly' | 'yearly'; day: number; month: number | null; categoryLabel: string; categoryKey: string; seen: { date: string; cents: number }[]; type: FixedType | null; provider: string | null; startDate: string | null; endDate: string | null; noticeDays: number | null; notes: string | null; reserveCents?: number | null };
}

export interface FixedDetailInput {
  now: Date;
  lang: Lang;
  demo: boolean;
  state?: string | null;
  commitments: CommitmentDetail[];
  series: number[];
  // The real "did this land in the current cycle" check (task-5-fix2.md fix #6) — computed by the hook
  // via getCommitmentPaidThisCycle, real for demo and non-demo alike.
  paidThisCycle: { iso: string; cents: number } | null;
  /** The day it falls due in this period, null when it does not. Not given (the demo): the next due day from today on. */
  dueThisPeriod?: string | null;
  /** For how many periods a bill that stopped was not seen (periodsNotSeen). */
  notSeen?: number | null;
}

export function buildFixedDetail(i: FixedDetailInput, id: number): FixedDetailModel | null {
  const c = i.commitments.find((x) => x.id === id);
  if (!c) return null;
  const cost = costOf(c);
  const today = amsterdamDay(i.now);
  // Real data gives the day in this period, the one the Fixed costs list shows. The demo's rent is expected on the payday after it (the frame), so there it is the next day from today on;
  // a quarterly or yearly cost is only expected in the period that holds its day.
  const expectedIso = i.dueThisPeriod !== undefined ? i.dueThisPeriod : c.cadence === 'monthly' ? occurrenceFrom(cost, today, 1) : null;
  // "Housing association · monthly, 24th" (prototype/parts/4b-extra-screens.html:191). Huur's own explicit
  // `provider` field wins (its label "Huur" carries no "·" — task-5-fix1.md ruling R4/minors); a
  // commitment without one falls back to splitting a compound label like "Energie · Eneco".
  const provider = c.provider ?? (c.label.includes('·') ? c.label.split('·')[1]!.trim() : c.label);
  // Composer arguments are English source (formatDay(iso, 'en')) — both composers call tr() themselves.
  // The prototype only ever shows the "verwacht" chip statically, styled `chip fine`
  // (4b-extra-screens.html:194) — there's no second state to reverse-engineer a distinct style from, so
  // "betaald" reuses the same `fine` tone rather than inventing a new one (task-5-fix3.md item 5).
  const status = i.paidThisCycle
    ? { text: paidOn(formatDay(i.paidThisCycle.iso, 'en'), i.lang), tone: 'fine' as const }
    : i.notSeen != null ? { text: notSeenPeriods(i.notSeen, i.lang), tone: 'tight' as const }
    : { text: expectedIso ? expectedOn(formatDay(expectedIso, 'en'), i.lang) : '', tone: 'fine' as const };
  const history = i.demo ? FIXED_DETAIL_HISTORY[c.id] ?? [] : []; // ponytail: no real per-commitment history query yet outside demo
  // A health insurance without an end date runs to 31 December (the suggestion is shown, not stored).
  const endDate = c.endDate ?? (c.type === 'health_insurance' ? healthInsuranceEnd(i.now) : null);
  const contract: FixedDetailContract | null = c.type || c.startDate || c.endDate || c.notes
    ? { type: c.type, typeLabel: c.type ? t(typeLabelId(c.type), i.lang) : null, provider: c.provider, startDate: c.startDate, endDate, noticeBy: endDate ? noticeDeadline(endDate, c.noticeDays ?? DEFAULT_NOTICE_DAYS) : null, noticeDays: c.noticeDays, notes: c.notes, status: contractStatus({ endDate, noticeDays: c.noticeDays }, i.now) }
    : null;
  const label = trStored(c.label, i.lang);
  // A quarterly cost is due four times a year: the month it is due in next. One that is over keeps the month it had.
  const dueMonth = c.dueMonth == null ? null : Number((occurrenceFrom(cost, today, 1) ?? `0000-${c.dueMonth}`).split('-')[1]);
  const named = c.provider != null || c.label.includes('·');
  const now = { start: today, end: today }; // nothing is set aside for a contract that is over
  const reserveCents = reserveOf(cost, now);
  return {
    label,
    initials: (i.demo && FIXED_DETAIL_INITIALS[c.id]) || initials(label),
    inactiveTitle: noLongerActiveQuestion(c.label, i.lang),
    inactiveToast: setInactive(c.label, i.lang),
    provider,
    meta: c.cadence === 'monthly' ? commitmentMonthlyOnDay(provider, c.dueDay, i.lang) : named ? dotLine([trStored(provider, i.lang), cadenceInMonth(c, i.lang)], i.lang) : cadenceInMonth(c, i.lang),
    amountCents: c.amountCents,
    status,
    categoryKey: c.categoryKey,
    categoryLabel: trStored(c.categoryLabel, i.lang),
    series: i.series,
    // "12 maanden · € 1.100 → € 1.150 sinds juli (+ 4,5 %)" is the prototype's own literal caption for
    // this exact series (prototype/parts/4b-extra-screens.html:198); a real caption formula (from/to/%
    // change derived from the series) is Phase 3/8 work.
    // Huur's literal caption belongs to Huur's demo series only (the only commitment with demo detail data).
    seriesCaption: i.demo && FIXED_DETAIL_HISTORY[c.id] ? t('12-months-eur-1-100-eur-1-150-since-july-4-5', i.lang) : '', // ponytail: no real caption formula yet
    history: history.map((h) => ({ date: formatDay(h.iso, i.lang), amountCents: h.amountCents })),
    contract,
    ...(c.cadence !== 'monthly' && {
      yearly: { dueMonth: dueMonth == null ? null : monthName(dueMonth, i.lang), reserveCents, calculated: reserveCents === reserveOf({ ...cost, reserveCents: null }, now) },
      bankSeen: history.length > 0 || c.lastSeenIso != null || i.paidThisCycle != null,
    }),
    // The demo shows the section only in its own frames (?state=household and ?state=shared); a real phone when it has someone to share with. An estimate is no bill
    // yet: the others would see one, and half of it would enter the balance although nobody paid (ruling T4-g), also after the owner corrected it (F-2).
    household: (i.demo ? i.state === 'household' || i.state === 'shared' : !!((c.householdOn && !c.estimate) || c.share)) ? {
      shared: c.share ? { shareId: c.share.shareId, yourShareCents: c.share.yourShareCents, ratio: c.share.ratio, others: c.share.others.map((o) => ({ name: o.name, hue: o.color })) } : null,
      // A cost another member shared (a negative id) has no commitment here to split again.
      cost: c.id > 0 ? { attachedId: c.id, label: c.label, amountCents: c.amountCents, cadence: c.cadence, dueDay: c.dueDay, dueMonth: c.dueMonth ?? null, categoryKey: c.categoryKey, ...(c.share && { current: { mode: c.share.mode, percents: c.share.percents, since: c.share.since } }) } : null,
    } : null,
    candidate: {
      name: c.label, amountCents: c.amountCents, cadence: c.cadence, day: c.dueDay, month: c.dueMonth ?? null, categoryLabel: c.categoryLabel, categoryKey: c.categoryKey,
      seen: history.map((h) => ({ date: formatDay(h.iso, 'en'), cents: h.amountCents })),
      type: c.type, provider: c.provider, startDate: c.startDate, endDate: c.endDate, noticeDays: c.noticeDays, notes: c.notes,
      ...(c.cadence !== 'monthly' && { reserveCents: c.reserveCents ?? null }),
    },
  };
}

export function useFixedDetail(id: number) {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.fixedDetail, demo, state, lang, id], meta: FORMATTED,
    queryFn: async (): Promise<FixedDetailModel | null> => {
      const db = getDb();
      const { cycle, payday, salaryDates } = await currentCycle(db, now, { demo });
      const [commitments, paid] = await Promise.all([
        listCommitmentDetails(db),
        getCommitmentPaidThisCycle(db, id, cycle.start, cycle.end),
      ]);
      // The demo's rent went off the day before its period; its frame expects it on the next payday (ruling C).
      const paidThisCycle = demo && paid && paid.iso < cycle.start ? null : paid;
      // The spark series is the commitment's own category (not always 'wonen' — task-5-fix2.md ruling
      // W4), so it's fetched after the commitment lookup, not in the same Promise.all.
      const categoryKey = commitments.find((c) => c.id === id)?.categoryKey ?? CATEGORY_KEY.housing;
      // In demo only Huur has detail data; demoAnalytics.fixedSeries is Huur's own rent history, so any
      // other demo commitment gets no series rather than Huur's.
      const series = demo && !FIXED_DETAIL_HISTORY[id] ? [] : await getCategorySeries(db, categoryKey, demo, cycle, salaryDates);
      // ponytail: demoAnalytics.fixedSeries is demo-only reference data — outside demo an empty real
      // series (a new install has no earlier cycle with spend) stays empty rather than
      // silently substituting the demo's own numbers (task-5-fix3.md item 4).
      const filledSeries = series.length ? series : demo && FIXED_DETAIL_HISTORY[id] ? demoAnalytics.fixedSeries : [];
      const cost = commitments.find((c) => c.id === id);
      const days = cost ? dueDates(costOf(cost), cycle) : []; // of two bills in one period the one its newest debit did not pay
      const dueThisPeriod = days.find((d) => !cost?.lastDebitIso || !debitPays(cost.lastDebitIso, d, cost.cadence)) ?? days[0] ?? null;
      return buildFixedDetail({ now, lang, demo, state, commitments, series: filledSeries, paidThisCycle, ...(!demo && cost && { dueThisPeriod, notSeen: periodsNotSeen(cost, now, payday ?? 1, salaryDates) }) }, id);
    },
  });
}
