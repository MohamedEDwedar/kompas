import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { demoFigures, demoParts } from '@/data/demo/money';
import { explainFigures, type MoneyFigures, type MoneyPart } from '@/data/repos/money';
import type { BuiltExplainKind, ExplainLine, ExplainModel, ExplainSheetProps } from '@/engine/explain';
import { resolvePeriod, THIS_PERIOD, type PeriodSel, type ResolvedPeriod } from '@/engine/period';
import { t, trStored } from '@/i18n';
import { perDayDays } from '@/i18n/compose';
import { useClock } from '@/lib/clock';
import { amsterdamDay, formatDay } from '@/lib/dates';
import { formatCents } from '@/lib/money';
import { FORMATTED } from '@/lib/queryMeta';
import type { Scope } from '@/sharing/scope';
import { useSession, type Lang } from '@/state/session';
import type { TodayModel } from './useToday';
import { cycleEnv, periodLabel } from './useResolvedPeriod';
import { qk } from './queryKeys';

export type { BuiltExplainKind, ExplainKind, ExplainSheetProps } from '@/engine/explain';

export type ExplainBuilder = (o: { sel: PeriodSel; now: Date; lang: Lang; demo: boolean; props: Record<string, unknown> }) => Promise<ExplainModel | null>;

function moneyModel(kind: BuiltExplainKind, n: MoneyFigures, parts: MoneyPart[], p: ResolvedPeriod, lang: Lang): ExplainModel {
  const head = { title: t('how-is-this-calculated', lang), period: periodLabel(p.window, lang, p.sel) };
  const note = t('transfers-between-your-own-accounts-are-not-coun', lang);
  const partsOf = (fixed: boolean) => parts.filter((x) => x.fixed === fixed).map((x) => ({ label: trStored(x.label, lang), cents: x.cents, link: { route: `/money/category/${x.key}` } }));
  const inLine: ExplainLine = { id: 'in', label: t('in', lang), cents: n.inCents, sign: '+', link: { route: '/money/transactions' } };
  // Under Out the two lines add up to it; under Kept they are taken off In.
  const outLines = (sign: '+' | '−'): ExplainLine[] => [
    { id: 'fixed', label: t('fixed-costs', lang), cents: n.outFixedCents, sign, parts: partsOf(true), link: { route: '/plan/fixed' } },
    { id: 'variable', label: t('variable-spending', lang), cents: n.outVariableCents, sign, parts: partsOf(false), link: { route: '/money' } },
  ];
  if (kind === 'in') return { ...head, lines: [inLine], total: { label: t('in', lang), cents: n.inCents } };
  if (kind === 'kept') return { ...head, lines: [inLine, ...outLines('−')], total: { label: t('kept', lang), cents: n.keptCents }, foot: { label: t('saved-to-your-own-savings', lang), cents: n.savedCents }, note };
  return { ...head, lines: outLines('+'), total: { label: t('out', lang), cents: n.outCents }, note };
}

const money = (kind: BuiltExplainKind): ExplainBuilder => async ({ sel, now, lang, demo, props }) => {
  if (demo) return moneyModel(kind, demoFigures, demoParts, resolvePeriod(sel, { payday: 24, today: amsterdamDay(now), firstBooking: null }), lang);
  const db = getDb();
  const p = resolvePeriod(sel, await cycleEnv(db, now));
  const { figures, parts } = await explainFigures(db, p, (props.scope as Scope | undefined) ?? 'all');
  return moneyModel(kind, figures, parts, p, lang);
};

/** The registry, by `props.kind`. Today's 'left' is `leftModel`: it needs no query of its own.
 *  Nothing opens 'spent' yet: C6 gives Plan and Today a Spent figure that does. */
export const EXPLAIN_BUILDERS: Record<BuiltExplainKind, ExplainBuilder> = { in: money('in'), out: money('out'), spent: money('spent'), kept: money('kept'), due: async () => null, outstanding: async () => null, health: async () => null };

export function useExplain(kind: BuiltExplainKind, props: ExplainSheetProps = {}) {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const sel = props.sel ?? THIS_PERIOD;
  const scope = props.scope ?? 'all';
  return useQuery({
    queryKey: [qk.explain, demo, kind, sel, scope, lang, amsterdamDay(now)], meta: FORMATTED,
    // The kind comes from the sheet's untyped props at run time: an unknown one shows nothing.
    queryFn: async () => (await EXPLAIN_BUILDERS[kind]?.({ sel, now, lang, demo, props })) ?? null,
  });
}

/** Today's "Left to spend": the terms Today already holds (useToday().data.explain), row by row. The labels carry their "− ". */
export function leftModel(e: NonNullable<TodayModel['explain']>, lang: Lang): ExplainModel {
  const line = (id: string, label: string, cents: number, link: ExplainLine['link'], details?: string[]): ExplainLine => ({ id, label: t(label, lang), cents, sign: '', link, details });
  return {
    title: t('how-is-this-calculated', lang),
    baseline: true,
    lines: [
      line('income', 'income-this-period', e.incomeCents, { sheet: 'income' }),
      line('fixed', 'fixed-costs-3', e.fixedCents, { route: '/plan/fixed' }),
      line('provisions', 'yearly-fixed-costs-2', e.provisionsCents, { route: '/plan/provisions' }),
      line('savings', 'savings-buffer', e.savingsCents, { route: '/plan/goals' }),
      ...(e.instalmentsCents > 0
        ? [line('instalments', 'instalments-due', e.instalmentsCents, { route: '/plan/outstanding' }, e.instalments.map((d) => `${trStored(d.label, lang)} · ${formatDay(d.date, lang)} · ${formatCents(d.amountCents, { lang })}`))]
        : []),
      line('variable', 'variable-spent', e.variableCents, { route: '/money/transactions' }),
    ],
    total: { label: t('left-to-spend', lang), cents: e.freeCents },
    foot: { label: perDayDays(e.days, lang), cents: e.perDayCents },
  };
}
