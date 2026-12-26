import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { demoDueInput } from '@/data/demo/due';
import { DEMO_HEALTH } from '@/data/demo/explain';
import { demoFigures, demoParts } from '@/data/demo/money';
import { currentHealth } from '@/data/repos/analytics';
import { currentCycle } from '@/data/repos/engineInputs';
import { listLiabilities } from '@/data/repos/liabilities';
import { explainFigures, type MoneyFigures, type MoneyPart } from '@/data/repos/money';
import { loadDue } from '@/data/repos/payments';
import { dueList, type DueItem, type SavingAsked } from '@/engine/due';
import type { BuiltExplainKind, ExplainLine, ExplainModel, ExplainSheetProps } from '@/engine/explain';
import { discretionaryOf } from '@/engine/health';
import { resolvePeriod, THIS_PERIOD, type PeriodSel, type PeriodWindow, type ResolvedPeriod } from '@/engine/period';
import { t, tr, trStored } from '@/i18n';
import { leftAfterTakes, perDayDays, putAsideFor, puttingAsideFor } from '@/i18n/compose';
import { useClock } from '@/lib/clock';
import { amsterdamDay, formatDay } from '@/lib/dates';
import { sourceNumber } from '@/lib/format';
import { formatCents } from '@/lib/money';
import { FORMATTED } from '@/lib/queryMeta';
import { paymentRoute } from '@/navigation/paymentRoute';
import type { Scope } from '@/sharing/scope';
import { useSession, type Lang } from '@/state/session';
import { nextInstalmentOf } from './useLiabilities';
import type { LeftPart, TodayModel } from './useToday';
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

// The period Plan's explanations are about: the one Today's hero counts to payday, not one the picker chose.
const demoWindow = (now: Date) => resolvePeriod(THIS_PERIOD, { payday: 24, today: amsterdamDay(now), firstBooking: null }).window;

interface TakenAfter { today: string; perDayCents: number; savings: readonly SavingAsked[] }
/** At most so many saving plans are named. */
const PLANS = 3;
/**
 * Of the savings those that come off first: of today, or else of the next payday. What a saving plan puts aside is no transfer that is asked for, so each plan has a
 * sentence of its own: what is there for it today, or what it takes from its next part on.
 */
function takenNote({ today, perDayCents, savings }: TakenAfter, lang: Lang): string | undefined {
  const amount = (cents: number) => formatCents(cents, { lang });
  const asked = savings.filter((s) => s.planId === undefined), day = asked[0]?.day;
  const first = day ? { amount: amount(asked.reduce((a, s) => (s.day === day ? a + s.cents : a), 0)), ...(day > today && { day: formatDay(day, 'en') }) } : null;
  const plans = savings.filter((s, i) => s.planId !== undefined && savings.findIndex((x) => x.planId === s.planId) === i).slice(0, PLANS);
  const lines = [
    ...(first || perDayCents > 0 ? [leftAfterTakes(perDayCents > 0 ? amount(perDayCents) : null, first, lang)] : []),
    ...plans.map((p) => (p.day <= today ? putAsideFor : puttingAsideFor)(amount(p.cents), p.name ?? '', lang)),
  ];
  return lines.length ? lines.join(' ') : undefined;
}

/**
 * Due: what is still to pay before the period ends, the Due list's rows of those days. A row without an amount is not in the sum. `after`: what "Left after" takes off
 * besides them, null without a balance: else nobody can follow the figure of a row (K-12).
 */
function dueModel(items: Pick<DueItem, 'source' | 'label' | 'day' | 'amountCents' | 'target'>[], period: PeriodWindow, lang: Lang, after: TakenAfter | null): ExplainModel {
  const inPeriod = items.filter((d) => d.day <= period.end && d.amountCents != null);
  const line = (id: string, label: string, route: string, rows: typeof inPeriod): ExplainLine => ({
    id, label: t(label, lang), cents: rows.reduce((a, d) => a + d.amountCents!, 0), sign: '+', link: { route },
    parts: rows.map((d) => ({ label: `${trStored(d.label, lang)} · ${formatDay(d.day, lang)}`, cents: d.amountCents!, link: { route: paymentRoute(d.target) as string } })),
  });
  const lines = [
    line('fixed', 'fixed-costs', '/plan/fixed', inPeriod.filter((d) => d.source !== 'outstanding')),
    line('instalments', 'instalments-due-2', '/plan/outstanding', inPeriod.filter((d) => d.source === 'outstanding')),
  ];
  return {
    title: t('how-is-this-calculated', lang), period: periodLabel(period, lang), lines, total: { label: t('due-this-period', lang), cents: lines[0].cents + lines[1].cents },
    note: after ? takenNote(after, lang) : undefined,
  };
}

const due: ExplainBuilder = async ({ now, lang, demo }) => {
  if (demo) { const i = demoDueInput(null)!; return dueModel(dueList(i), demoWindow(now), lang, { ...i, savings: i.savings ?? [] }); } // the Due page's own rows
  const { items, cycle, q, savings, balanceNowCents } = await loadDue(getDb(), now);
  return dueModel(items, cycle, lang, balanceNowCents == null ? null : { today: amsterdamDay(now), perDayCents: q.perDayCents, savings });
};

// What is owed now, so without a period. The demo reads its database, as the Outstanding screen does.
const outstanding: ExplainBuilder = async ({ now, lang }) => {
  // A provider that is paid off has no line; one whose balance nobody knows has, and says so.
  const rows = (await listLiabilities(getDb(), now)).filter((l) => l.currentBalanceCents !== 0 || l.balanceSource === 'unknown');
  return {
    title: t('how-is-this-calculated', lang),
    lines: rows.map((l): ExplainLine => {
      const next = nextInstalmentOf(l, now);
      const detail = l.balanceSource === 'unknown' ? t('balance-unknown-edit', lang)
        : next.date && next.cents != null ? `${t('next-instalment', lang)} · ${formatDay(next.date, lang)} · ${formatCents(next.cents, { lang })}` : null;
      return { id: `liability${l.id}`, label: trStored(l.label, lang), cents: l.currentBalanceCents, sign: '+', link: { route: '/plan/outstanding' }, ...(detail && { details: [detail] }) };
    }),
    total: { label: t('outstanding', lang), cents: rows.reduce((a, l) => a + l.currentBalanceCents, 0) },
  };
};

// Health: the amounts its four figures are made of, after the income three of them are shares of. They are no sum, so no total.
function healthModel(h: typeof DEMO_HEALTH, period: PeriodWindow, lang: Lang): ExplainModel {
  const line = (id: string, label: string, cents: number, route: string, ...details: string[]): ExplainLine => ({ id, label: t(label, lang), cents, sign: '', link: { route }, ...(details.length > 0 && { details }) });
  const amount = (label: string, cents: number) => `${t(label, lang)} · ${formatCents(cents, { lang })}`;
  const share = (bps: number) => `${tr(`${Math.round(bps / 100)} %`, lang)} ${t('of-income-received', lang)}`;
  return {
    title: t('how-is-this-calculated', lang),
    period: periodLabel(period, lang),
    lines: [
      line('income', 'income-received', h.incomeCents, '/plan/income'),
      line('savings-rate', 'moved-to-savings', h.movedCents, '/plan/savings', share(h.row.savingsRateBps)),
      // The Buffer is measured against a usual month: both parts of it are named, so that the number can be followed.
      line('buffer', 'buffer-2', h.bufferCents, '/plan/savings', `${tr(sourceNumber(h.row.bufferMonthsX100 / 100, 1), lang)} ${t('months-of-usual-costs', lang)}`,
        amount('fixed-costs', h.fixedCents), amount('usual-variable-spending', h.usualVariableCents)),
      line('fixed-ratio', 'fixed-costs', h.fixedCents, '/plan/fixed', share(h.row.fixedRatioBps)),
      line('discretionary', 'discretionary-2', h.discretionaryCents, '/money', share(h.row.discretionaryRatioBps)),
    ],
  };
}

const health: ExplainBuilder = async ({ now, lang, demo }) => {
  if (demo) return healthModel(DEMO_HEALTH, demoWindow(now), lang);
  const db = getDb();
  const { cycle } = await currentCycle(db, now);
  const { summary, row, bufferCents, usualVariableCents } = await currentHealth(db, cycle);
  return healthModel({ incomeCents: summary.income.receivedCents, movedCents: summary.savings.movedCents, bufferCents, usualVariableCents, fixedCents: summary.fixed.dueCents, discretionaryCents: discretionaryOf(summary), row }, cycle, lang);
};

/** The registry, by `props.kind`. Today's 'left' is `leftModel`: it needs no query of its own.
 *  Nothing opens 'spent': the sheet shows what left the account, Today's day bars show variable spending. */
export const EXPLAIN_BUILDERS: Record<BuiltExplainKind, ExplainBuilder> = { in: money('in'), out: money('out'), spent: money('spent'), kept: money('kept'), due, outstanding, health };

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
  // The costs behind a fixed term, each with its page (another member's cost opens Shared costs).
  const costs = (parts?: LeftPart[]) => (parts?.length ? { parts: parts.map((p) => ({ label: trStored(p.label, lang), cents: p.cents, link: { route: paymentRoute({ type: 'commitment', id: p.id }) as string } })) } : {});
  return {
    title: t('how-is-this-calculated', lang),
    lines: [
      line('income', 'income-this-period', e.incomeCents, { sheet: 'income' }),
      { ...line('fixed', 'fixed-costs-3', e.fixedCents, { route: '/plan/fixed' }), ...costs(e.fixedParts) },
      { ...line('provisions', 'yearly-fixed-costs-2', e.provisionsCents, { route: '/plan/fixed?filter=yearly' }), ...costs(e.yearlyParts) },
      line('savings', e.moreThanBuffer ? 'savings-3' : 'savings-buffer', e.savingsCents, { route: '/plan/savings' }),
      ...(e.instalmentsCents > 0
        ? [line('instalments', 'instalments-due', e.instalmentsCents, { route: '/plan/outstanding' }, e.instalments.map((d) => `${trStored(d.label, lang)} · ${formatDay(d.date, lang)} · ${formatCents(d.amountCents, { lang })}`))]
        : []),
      line('variable', 'variable-spent', e.variableCents, { route: '/money/transactions' }),
    ],
    total: { label: t('left-to-spend', lang), cents: e.freeCents },
    foot: { label: perDayDays(e.days, lang), cents: e.perDayCents },
  };
}
