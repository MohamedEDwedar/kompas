import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listIncomeSeen, listIncomeSources, type IncomeSourceRow } from '@/data/repos/income';
import { getSetting } from '@/data/repos/settings';
import { incomeMonthlyOnDay, monthlyOnDay, yearlyInMonth } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';

const NL_MONTHS = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];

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
  confirmed: boolean;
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
  const sources: IncomeSourceModel[] = i.incomeSources.map((s) => ({
    id: s.id,
    name: s.label,
    initials: s.initials ?? initialsOf(s.label),
    meta: s.cadence === 'monthly' && s.dayOfMonth != null
      ? monthlyOnDay(s.dayOfMonth, i.lang)
      : s.month != null
        // "niet bevestigd" (13e maand, not Vakantiegeld) isn't `!confirmed` — both are confirmed: 0 in
        // the fixture. The real signal is whether the source has recurred enough to be established:
        // Vakantiegeld (detectedJson seen: 3) shows plain "jaarlijks, mei"; 13e maand (seen: 1) shows the
        // suffix. task-5-fix1.md ruling R4.
        ? yearlyInMonth(NL_MONTHS[s.month - 1], (s.detectedSeen ?? 0) >= 2, i.lang)
        : '',
    amountCents: s.amountCents,
    amountMuted: !s.confirmed,
    primary: s.isPrimary,
    confirmed: s.confirmed,
  }));
  return {
    meta: incomeMonthlyOnDay(formatCents(primary?.amountCents ?? 0, { whole: true }), i.payday, i.lang),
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
    queryKey: ['income', demo, state, lang],
    queryFn: async (): Promise<IncomeModel> => {
      const db = getDb();
      const [payday, incomeSources, incomeSeen] = await Promise.all([getSetting<number>(db, 'payday'), listIncomeSources(db), listIncomeSeen(db)]);
      return buildIncome({ now, lang, payday: payday ?? 1, incomeSources, incomeSeen });
    },
  });
}
