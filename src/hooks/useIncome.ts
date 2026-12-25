import { useQuery } from '@tanstack/react-query';
import { incomeMonthlyCents } from '@/engine/income';
import type { IncomeEditRow } from '@/components/sheets/IncomeEdit';
import { getDb } from '@/data/db';
import { listIncomeSeen, listIncomeSources, type IncomeSourceRow } from '@/data/repos/income';
import { getSetting } from '@/data/repos/settings';
import { t, trStored } from '@/i18n';
import { MONTH_NAMES } from '@/lib/dates';
import { incomeMonthlyOnDay, monthlyOnDay, yearlyInMonth } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';


// prototype/parts/7-js.html initials(): the same split-on-"·"/"," rule used elsewhere, kept here only as
// a fallback for a source without its own `initials` override (see src/data/schema.ts's comment on why
// PlanIncome's "WB"/"VG"/"13" aren't always derivable from `label`).
function initialsOf(name: string): string {
  const words = name.replace(/[·,].*$/, '').split(/\s+/).filter(Boolean);
  return words.slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';
}

export interface IncomeSourceModel {
  id: number;
  name: string;
  initials: string;
  meta: string;
  amountCents: number;
  amountMuted: boolean;
  primary: boolean;
  /** A yearly income whose month is not known: it counts in no period until the owner picks one. */
  monthUnknown?: boolean;
  // What the Income sheet edits (Phase 2).
  edit?: IncomeEditRow;
}

export interface IncomeModel {
  meta: string;
  sources: IncomeSourceModel[];
  seen: { date: string; cents: number }[];
}

export interface IncomeInput {
  now: Date;
  lang: Lang;
  payday: number;
  incomeSources: IncomeSourceRow[];
  incomeSeen: { date: string; cents: number }[];
}

export function buildIncome(i: IncomeInput): IncomeModel {
  const primary = i.incomeSources.find((s) => s.isPrimary);
  const sources: IncomeSourceModel[] = i.incomeSources.map((s) => {
    // The muted amount (the demo's 13th month: seen once, not confirmed in the fixture) is the only trace of "not confirmed" left:
    // the prototype still draws it grey, without the old suffix. Real rows are all confirmed (auto-record).
    const established = s.confirmed || (s.detectedSeen ?? 0) >= 2;
    return {
      id: s.id,
      name: trStored(s.label, i.lang),
      initials: s.initials ?? initialsOf(s.label),
      meta: s.cadence === 'fourweekly'
        ? t('every-4-weeks', i.lang)
        : s.cadence === 'monthly' && s.dayOfMonth != null
        ? monthlyOnDay(s.dayOfMonth, i.lang)
        : s.month != null
          ? yearlyInMonth(MONTH_NAMES[s.month - 1], i.lang)
          : s.cadence === 'yearly' ? t('yearly-2', i.lang) : '',
      amountCents: s.amountCents,
      amountMuted: !established,
      primary: s.isPrimary,
      ...(s.cadence === 'yearly' && s.month == null && { monthUnknown: true }),
      edit: { id: s.id, label: s.label, amountCents: s.amountCents, cadence: s.cadence, anchorDate: s.anchorDate, dayOfMonth: s.dayOfMonth, month: s.month, isPrimary: s.isPrimary },
    };
  });
  return {
    meta: incomeMonthlyOnDay(formatCents(primary ? incomeMonthlyCents(primary.cadence, primary.amountCents) : 0, { lang: i.lang, whole: true }), i.payday, i.lang),
    sources,
    seen: i.incomeSeen,
  };
}

export function useIncome() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.income, demo, state, lang], meta: FORMATTED,
    queryFn: async (): Promise<IncomeModel> => {
      const db = getDb();
      const [payday, incomeSources, incomeSeen] = await Promise.all([getSetting<number>(db, 'payday'), listIncomeSources(db), listIncomeSeen(db)]);
      return buildIncome({ now, lang, payday: payday ?? 1, incomeSources, incomeSeen });
    },
  });
}
