import { useQuery } from '@tanstack/react-query';
import type { ProvisionEditRow } from '@/components/sheets/ProvisionEdit';
import { getDb } from '@/data/db';
import { listCalendarEvents, listProvisions, type CalendarEventRow, type ProvisionRow } from '@/data/repos/provisions';
import { CALENDAR_EVENT_META_IDS, PROVISION_TEXT_IDS } from '@/data/demo/provisions';
import { t, tr } from '@/i18n';
import { perMonthSetAside, provisionAnnual, setAsideMonthly } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
// English first bridge (until the Task 3 codemod): the Dutch-keyed month names this hook was written against.
import months from '@i18n/legacy-months.json';

const NL_MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const NL_MONTHS_FULL = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];

// MonthStrip's abbreviated labels — the generated i18n/months.json (same source src/lib/dates.ts's
// tokenPass uses for "24 sep"), not a hand-rolled EN/AR array (task-5-fix1.md ruling R7).
function monthAbbr(idx: number, lang: Lang): string {
  const nl = NL_MONTHS[idx];
  return lang === 'nl' ? nl : ((months as Record<string, Record<string, string>>)[lang]?.[nl] ?? nl);
}

export interface ProvisionModelRow {
  // The provision's own id (cost rows) or the calendar event's id (the income row) — task-7-brief.md's
  // PlanProvisions needs it: only Vakantie/APK (ids 1/3) carry `onclick="openSheet('sh-provision')"` in
  // the prototype (3-scan-plan.html:146,148); Eigen risico (id 2) and the income row have none. That
  // selective wiring isn't derivable from any other field here, so the screen matches it by id.
  id: number;
  label: string;
  meta: string;
  amountText: string;
  coveredLabel: string | null; // "gedekt" / "niet gedekt", translated; null for the income row
  covered: boolean | null; // drives the chip's status colour; null for the income row (no chip)
  income: boolean;
  // What the Provision sheet edits (cost rows, Phase 2).
  edit?: ProvisionEditRow;
}

export interface ProvisionsModel {
  meta: string;
  months: { label: string; on: boolean; now: boolean }[];
  rows: ProvisionModelRow[];
}

export interface ProvisionsInput {
  now: Date;
  lang: Lang;
  demo: boolean;
  provisionsCents: number;
  provisions: ProvisionRow[];
  calendarEvents: CalendarEventRow[];
}

export function buildProvisions(i: ProvisionsInput): ProvisionsModel {
  const currentMonth = i.now.getMonth() + 1;
  // The prototype's MonthStrip dot is "on" for any event that month, cost/income/admin alike (mrt and
  // nov are admin-only months and still show a dot) — task-5-fix1.md ruling R4.
  const months_ = NL_MONTHS.map((_, idx) => ({
    label: monthAbbr(idx, i.lang),
    on: i.calendarEvents.some((e) => e.month === idx + 1),
    now: idx + 1 === currentMonth,
  }));

  // The 3 cost rows' "<month> · € X per jaar" / "€ Y /mnd" text and "gedekt"/"niet gedekt" chip are
  // prototype literals no formula reproduces (task-5-fix1.md ruling R4) — full-sentence dictionary ids
  // keyed by provision id, demo mode only (task-5-fix2.md ruling W4: non-demo rows use the real row data).
  const costRows: ProvisionModelRow[] = i.provisions.map((p) => {
    const ids = i.demo ? PROVISION_TEXT_IDS[p.id] : undefined;
    const [, nextMonth] = (p.nextDue ?? '').split('-').map(Number);
    return {
      id: p.id,
      label: tr(p.label, i.lang),
      meta: ids
        ? t(ids.metaId, i.lang)
        : nextMonth
          ? provisionAnnual(NL_MONTHS_FULL[nextMonth - 1], formatCents(p.annualAmountCents, { whole: true }), i.lang)
          : '',
      amountText: ids ? t(ids.monthlyId, i.lang) : perMonthSetAside(formatCents(p.monthlySetAsideCents, { whole: true }), i.lang),
      coveredLabel: t(p.covered ? 'covered' : 'not-covered', i.lang),
      covered: p.covered,
      income: false,
      edit: { id: p.id, label: p.label, annualAmountCents: p.annualAmountCents, nextDue: p.nextDue, kind: p.kind },
    };
  });
  // The "Gebeurtenissen" list's 4th row (Vakantiegeld only — showInProvisions filters out 13e maand).
  const incomeRows: ProvisionModelRow[] = i.calendarEvents
    .filter((e) => e.kind === 'income' && e.showInProvisions)
    .map((e) => {
      const metaId = i.demo ? CALENDAR_EVENT_META_IDS[e.id] : undefined;
      return {
        id: e.id,
        label: tr(e.label, i.lang),
        meta: metaId ? t(metaId, i.lang) : `${monthAbbr(e.month - 1, i.lang)} · ${t('income-3', i.lang)}`,
        // Amounts never mirror per language (AGENTS.md §3).
        amountText: `+ ${formatCents(e.typicalAmountCents ?? 0, { whole: true })}`,
        coveredLabel: null,
        covered: null,
        income: true,
      };
    });

  return {
    meta: setAsideMonthly(formatCents(i.provisionsCents, { whole: true }), i.lang),
    months: months_,
    rows: [...costRows, ...incomeRows],
  };
}

export function useProvisions() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: ['provisions', demo, state, lang],
    queryFn: async (): Promise<ProvisionsModel> => {
      const db = getDb();
      const [provisions, calendarEvents] = await Promise.all([listProvisions(db), listCalendarEvents(db)]);
      const provisionsCents = provisions.reduce((a, p) => a + p.monthlySetAsideCents, 0);
      return buildProvisions({ now, lang, demo, provisionsCents, provisions, calendarEvents });
    },
  });
}
