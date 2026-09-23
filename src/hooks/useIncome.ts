import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listIncomeSources, listPrimaryIncomeSeen, type IncomeSourceRow } from '@/data/repos/income';
import { getSetting } from '@/data/repos/settings';
import { incomeMonthlyOnDay, monthlyOnDay, yearlyInMonth } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';

const NL_MONTHS = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];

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
    initials: initialsOf(s.label),
    meta: s.cadence === 'monthly' && s.dayOfMonth != null
      ? monthlyOnDay(s.dayOfMonth, i.lang)
      : s.month != null
        ? yearlyInMonth(NL_MONTHS[s.month - 1], s.confirmed, i.lang)
        : '',
    amountCents: s.amountCents,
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
      const [payday, incomeSources, incomeSeen] = await Promise.all([getSetting<number>(db, 'payday'), listIncomeSources(db), listPrimaryIncomeSeen(db)]);
      return buildIncome({ now, lang, payday: payday ?? 1, incomeSources, incomeSeen });
    },
  });
}
