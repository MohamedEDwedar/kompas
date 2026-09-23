import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listCalendarEvents, listProvisions, type CalendarEventRow, type ProvisionRow } from '@/data/repos/provisions';
import { CALENDAR_EVENT_META_IDS, PROVISION_TEXT_IDS } from '@/data/demo/provisions';
import { t, tr } from '@/i18n';
import { perMonthSetAside, provisionAnnual, setAsideMonthly } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import months from '@i18n/months.json';

const NL_MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const NL_MONTHS_FULL = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];

// MonthStrip's abbreviated labels — the generated i18n/months.json (same source src/lib/dates.ts's
// tokenPass uses for "24 sep"), not a hand-rolled EN/AR array (task-5-fix1.md ruling R7).
function monthAbbr(idx: number, lang: Lang): string {
  const nl = NL_MONTHS[idx];
  return lang === 'nl' ? nl : ((months as Record<string, Record<string, string>>)[lang]?.[nl] ?? nl);
}

export interface ProvisionModelRow {
  label: string;
  meta: string;
  amountText: string;
  coveredLabel: string | null; // "gedekt" / "niet gedekt", translated; null for the income row
  income: boolean;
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
      label: tr(p.label, i.lang),
      meta: ids
        ? t(ids.metaId, i.lang)
        : nextMonth
          ? provisionAnnual(NL_MONTHS_FULL[nextMonth - 1], formatCents(p.annualAmountCents, { whole: true }), i.lang)
          : '',
      amountText: ids ? t(ids.monthlyId, i.lang) : perMonthSetAside(formatCents(p.monthlySetAsideCents, { whole: true }), i.lang),
      coveredLabel: t(p.covered ? 'gedekt' : 'niet-gedekt', i.lang),
      income: false,
    };
  });
  // The "Gebeurtenissen" list's 4th row (Vakantiegeld only — showInProvisions filters out 13e maand).
  const incomeRows: ProvisionModelRow[] = i.calendarEvents
    .filter((e) => e.kind === 'income' && e.showInProvisions)
    .map((e) => {
      const metaId = i.demo ? CALENDAR_EVENT_META_IDS[e.id] : undefined;
      return {
        label: tr(e.label, i.lang),
        meta: metaId ? t(metaId, i.lang) : `${monthAbbr(e.month - 1, i.lang)} · ${t('inkomen-2', i.lang)}`,
        // Amounts never mirror per language (AGENTS.md §3).
        amountText: `+ ${formatCents(e.typicalAmountCents ?? 0, { whole: true })}`,
        coveredLabel: null,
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
