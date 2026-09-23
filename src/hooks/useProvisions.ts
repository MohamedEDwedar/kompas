import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listCalendarEvents, listProvisions, type CalendarEventRow, type ProvisionRow } from '@/data/repos/provisions';
import { t } from '@/i18n';
import { setAsideMonthly } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';

const NL_MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

export interface ProvisionModelRow {
  label: string;
  meta: string;
  monthlyCents: number;
  covered: boolean | null; // null for the income rows, which carry no coverage chip
  income: boolean;
}

export interface ProvisionsModel {
  meta: string;
  months: { label: string; on: boolean; income: boolean; now: boolean }[];
  rows: ProvisionModelRow[];
}

export interface ProvisionsInput {
  now: Date;
  lang: Lang;
  provisionsCents: number;
  provisions: ProvisionRow[];
  calendarEvents: CalendarEventRow[];
}

export function buildProvisions(i: ProvisionsInput): ProvisionsModel {
  const currentMonth = i.now.getMonth() + 1;
  const months = NL_MONTHS.map((label, idx) => ({
    label,
    on: i.calendarEvents.some((e) => e.month === idx + 1 && e.kind !== 'admin'),
    income: i.calendarEvents.some((e) => e.month === idx + 1 && e.kind === 'income'),
    now: idx + 1 === currentMonth,
  }));

  const costRows: ProvisionModelRow[] = i.provisions.map((p) => ({
    label: p.label,
    meta: `${NL_MONTHS[(new Date(p.nextDue ?? `${i.now.getFullYear()}-01-01`).getMonth())]} · ${formatCents(p.annualAmountCents, { whole: true })} per jaar`,
    monthlyCents: p.monthlySetAsideCents,
    // ponytail: "gedekt"/"niet gedekt" needs the real coverage formula (Phase 3); until then, a
    // provision counts as covered when its own monthly set-aside would clear the annual amount.
    covered: p.monthlySetAsideCents * 12 >= p.annualAmountCents,
    income: false,
  }));
  const incomeRows: ProvisionModelRow[] = i.calendarEvents
    .filter((e) => e.kind === 'income')
    .map((e) => ({ label: e.label, meta: `${NL_MONTHS[e.month - 1]} · ${t('inkomen', i.lang)}`, monthlyCents: e.typicalAmountCents ?? 0, covered: null, income: true }));

  return {
    meta: setAsideMonthly(formatCents(i.provisionsCents, { whole: true }), i.lang),
    months,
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
      return buildProvisions({ now, lang, provisionsCents, provisions, calendarEvents });
    },
  });
}
