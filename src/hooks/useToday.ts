import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { runtime } from '@/platform/runtime';
import { listConnectionHeads, oldestBankSync } from '@/data/repos/bankConnections';
import { useQuery } from '@tanstack/react-query';
import { getDb, type Db } from '@/data/db';
import { listAccounts } from '@/data/repos/accounts';
import { listBudgetsWithSpend, type BudgetWithSpend } from '@/data/repos/budgets';
import { fixedFound, fixedViewOf, type FixedDueAndPaid } from '@/data/repos/commitments';
import { loadCycleInputs } from '@/data/repos/engineInputs';
import { dailySpend, firstImportAt, firstUnknownLiability, getSettings, salaryDates, todayCounts, type UnknownLiability } from '@/data/repos/today';
import { listRecentTransactions, type TxRowRaw } from '@/data/repos/transactions';
import { paydayNudge } from '@/engine/payday';
import { cycleFor, type Cycle } from '@/engine/cycle';
import { cycleQuantities, paceStatus, reserveOf, safeToSpend, type CycleInputs, type CycleQuantities, type PaceStatus } from '@/engine/budget';
import { useClock } from '@/lib/clock';
import { amsterdamDay, formatDay } from '@/lib/dates';
import { daysBetween } from '@/lib/dateMath';
import { t } from '@/i18n';
import { formatCents } from '@/lib/money';
import { dayOrdinal, stepsDone, stepsToGo, expectedOn, bankDisconnected, consentEnds, salaryReceivedSetAside, standingOrderOn, paydayFromSalary } from '@/i18n/compose';
import { useSession, type Lang } from '@/state/session';
import type { SheetId } from '@/state/overlay';
import type { IncomeEditRow } from '@/components/sheets/IncomeEdit';
import { listIncomeSources } from '@/data/repos/income';
import type { TxRowModel } from '@/components/TransactionRow';
import { mapTxRow } from './useTransactions';
import { analyticsFor, getBalance7 } from '@/data/repos/analytics';
import { listOpenPurchaseParts } from '@/data/repos/liabilities';
import { DEMO_FIXED_VIEW, DEMO_LEFT_PARTS, DEMO_SET_ASIDE_CENTS } from '@/data/demo/shared';
import { DEMO_INSTALMENTS, TODAY_LIABILITY_PARTS } from '@/data/demo/liabilities';
import { DEMO_ASKED } from '@/data/demo/household';
import type { PlannedPayment } from '@/data/repos/settleRows';
import { plannedLine, whoPays } from './plannedLine';
import { qk } from './queryKeys';
import { lastUpdateLine } from './lastUpdate';
import { bankStatus, todayStatus, type SourceStatus } from '@/services/status/sourceStatus';
import { DEMO_TODAY_BANK } from '@/data/demo/sourceStatus';
import { dailySpendCents } from '@/engine/daily';
import { FORMATTED } from '@/lib/queryMeta';

export interface BannerModel {
  tone: 'info' | 'tight' | 'over' | 'brand';
  title: string;
  sub?: string;
  route?: string;
  sheet?: SheetId;
  sheetProps?: Record<string, unknown>;
  action?: string;
  mutedAction?: string;
  // The muted action persists this setting instead of only toasting (the backup banner's "Later");
  // dismissValue is what it stores (default true; the payday banner stores its cycle's start).
  dismissKey?: 'backupBannerDismissed' | 'paydayBannerDismissed';
  dismissValue?: string;
  // The action opens the bank's app (DECISIONS #11: the pinned bank's app, Play Store fallback).
  openBankApp?: boolean;
  // The action starts a new consent for this connection (useReconnect).
  renew?: NonNullable<SourceStatus['renew']>;
}

// First-run checklist (kompas-ui-spec.md §5.1, 27 Sep 2026): the steps from empty to useful, in order. The next
// step is the first open one and alone carries the primary button; a done step shows its value.
export interface SetupStepModel {
  key: 'sources' | 'payday' | 'backup';
  state: 'done' | 'next' | 'open';
  title: string;
  sub?: string;
  value?: string;
  action?: string;
  route?: string;
  sheet?: SheetId;
}
export interface SetupChecklistModel { done: number; total: number; title: string; remaining: string; count: string; steps: SetupStepModel[] }

/** One fixed cost behind a term of Left to spend. A negative id is the cost of another household member (applyShares): it has no page of its own. */
export interface LeftPart { id: number; label: string; cents: number }
/** Left to spend's two fixed terms as the engine has them (cycleQuantities), and what each is made of. */
export interface LeftTerms { fixedCents: number; setAsideCents: number; fixedParts: LeftPart[]; yearlyParts: LeftPart[] }

export interface TodayModel {
  setup: boolean;
  payday: number | null;
  cycle: Cycle | null;
  hero: { safeCents: number; perDayEuros: number; negative: boolean } | null;
  balance: { cents: number; asOf: string; accounts: number } | null;
  fixed: {
    remainingCents: number;
    foundCents: number;
    next: { label: string; date: string; status: 'fine' | 'tight' | 'over'; shortCents?: number } | null;
  };
  liabilitiesCents: number;
  // Some provider's balance is unknown (counts 0): the Outstanding tile says "balance unknown · Edit".
  liabilitiesUnknown: boolean;
  // The provider "balance unknown · Edit" opens the edit sheet on (null when none, and in demo, whose sheet has its own values).
  unknownLiability: UnknownLiability | null;
  rulers: { categoryKey: string; label: string; spentCents: number; limitCents: number; status: PaceStatus }[];
  // kompas-ui-spec.md §4 (24 Sep 2026): Today's DayBars (variable spend per cycle day so far), the Saldo
  // sparkline, the Vaste lasten paid-so-far track and the Openstaand split.
  daily: { valuesCents: number[]; totalCents: number; averageCents: number; allowanceCents: number } | null;
  balanceSeries: number[];
  liabilityParts: { name: string; cents: number }[];
  // All variable-category budgets (not just the 3 Today rulers) — Check's category picker
  // (Task 8) needs the full set, e.g. "Kleding"/"Overig" which aren't Today rulers.
  categories: { categoryKey: string; label: string; spentCents: number; limitCents: number }[];
  // The Left to spend sheet's line items (Sheet/Explain, leftModel): the same numbers safeToSpend() already combines into `hero`,
  // kept individually here since the sheet shows each one. null exactly when `hero` is (no cycle).
  explain: {
    incomeCents: number;
    fixedCents: number;
    provisionsCents: number;
    savingsCents: number;
    variableCents: number;
    instalmentsCents: number;
    instalments: { label: string; date: string; amountCents: number }[];
    freeCents: number;
    perDayCents: number;
    days: number;
    // The costs behind `fixedCents` and `provisionsCents`, the largest first, none of 0. They add up to the two.
    fixedParts?: LeftPart[];
    yearlyParts?: LeftPart[];
    /** Members' payments that are in the plan as income and wait for the owner's answer: in none of these figures (G-4). */
    asked?: { name: string; cents: number }[];
  } | null;
  latest: TxRowModel[];
  sync: { state: 'ok' | 'syncing' | 'stale' | 'error' | 'never'; text: string };
  banners: BannerModel[];
  showReview: boolean;
  setupChecklist: SetupChecklistModel | null;
  paydayBanner: boolean;
}

/** Shaped exactly like what the repos above return, so buildToday never sees a database. */
export interface TodayInput {
  now: Date;
  lang: Lang;
  state: string | null;
  payday: number | null;
  // cycleFor(payday, now), computed once by the caller (useToday's queryFn already needs it for its
  // cycle-window queries); null exactly when payday is.
  cycle: Cycle | null;
  incomeCents: number;
  /** Members' payments that are in the plan as income and not counted before the owner has answered. */
  asked?: PlannedPayment[];
  variableSpentCents?: number; // the engine's, outside demo; absent: the budgets' sum (the demo's own literal)
  fixed: FixedDueAndPaid;
  // The engine's fixed terms, or the demo's own. `fixed` stays the Fixed costs tile's (what falls due this period, a yearly bill in full).
  leftTerms?: LeftTerms | null;
  budgets: BudgetWithSpend[];
  provisionsCents?: number; // without leftTerms
  savingsCents: number;
  liabilitiesCents: number;
  // Pay-later instalments falling due in the cycle (engine/outstanding.ts): subtracted from the free amount and listed in the explain.
  instalmentsDueCents?: number;
  instalments?: { label: string; date: string; amountCents: number }[];
  liabilitiesUnknown?: boolean;
  unknownLiability?: UnknownLiability | null;
  balance: { cents: number; asOf: string; accounts: number } | null;
  latest: TxRowRaw[];
  lastSyncAt: string | null; // with a bank connected: when the bank that is furthest behind last answered
  // First-run banner 6 (phone only; null on web and in demo): whether a folder and a passphrase are set, the
  // days since the first import, and whether the owner pressed "Later" (honoured for the first 7 days).
  backup?: { set: boolean; days: number; dismissed: boolean } | null;
  // Phase 2: the demo keeps the prototype's banners; real state adds the confirm banner after setup.
  demo?: boolean;
  // The detected main income before a payday is set ("Gevonden: € 3.300 op de 24e"), if any.
  // A payday the detection chose from the salary (auto-record): Today says so in one quiet line; `edit` is the main income Change opens.
  paydayDetected?: { day: number; edit?: IncomeEditRow } | null;
  // Phase 6b (§15.2): what to set aside after the salary arrived (engine/payday.ts paydayNudge), outside demo.
  saveNudge?: { cents: number; goal: string; standingDay: number | null } | null;
  // The connected bank's name, for the first-run checklist (null without a connection, and in demo).
  bankConnected?: string | null;
  // The bank whose consent ends soon or has ended (services/status): Today's one bank banner.
  bank?: SourceStatus | null;
  // Per-day variable spend from the cycle start to today (engine/daily.ts, or the demo series).
  dailyCents: number[];
  balanceSeries: number[];
  liabilityParts: { name: string; cents: number }[];
}

// Today shows these four budgets as CategoryTiles (kompas-ui-spec.md §5.2, 24 Sep 2026), in this order.
const RULER_KEYS = [CATEGORY_KEY.groceries, CATEGORY_KEY.eatingOut, CATEGORY_KEY.transport, CATEGORY_KEY.clothing] as const;

// 'payday' always shows the spinner (Screen/Today-Payday is mid-sync in the prototype); its
// lastSyncAt is otherwise indistinguishable from 'ok' (the demo overlay syncs it seconds before "now").
function buildSync(lastSyncAt: string | null, now: Date, lang: Lang, state: string | null): TodayModel['sync'] {
  if (state === 'payday') return { state: 'syncing', text: t('updating', lang) };
  return lastUpdateLine(lastSyncAt, now, lang);
}

// The first-run banners. Their demo subs ("Gevonden: € 3.300 op de 24e",
// "14 gevonden") are the prototype's own literals; the data-driven setup/no-payday states below reuse the
// same banners without them.
const paydayBanner = (lang: Lang, sub?: string): BannerModel => ({ tone: 'info', title: t('set-your-payday', lang), sub, sheet: 'income', action: t('set-up', lang) });
// Auto-record: the payday came from the detected salary; Change opens the income sheet on the main income.
const paydayLineBanner = (lang: Lang, p: NonNullable<TodayInput['paydayDetected']>): BannerModel => ({ tone: 'info', title: paydayFromSalary(p.day, lang), sheet: 'income', ...(p.edit && { sheetProps: { edit: p.edit } }), action: t('change', lang) });

// §5.1 banner 6 / §12 #16: `info` with "Later" for the first 7 days after the first import, then `tight`
// and no longer skippable.
function backupBanner(lang: Lang, b: TodayInput['backup']): BannerModel[] {
  if (!b || b.set || (b.days < 7 && b.dismissed)) return [];
  const base = { title: t('set-up-a-backup', lang), sub: t('required-after-7-days', lang), route: '/settings/backup', action: t('set-up', lang) };
  return b.days >= 7 ? [{ tone: 'tight', ...base }] : [{ tone: 'info', ...base, mutedAction: t('later', lang), dismissKey: 'backupBannerDismissed' }];
}

// Phase 6b (§15.2): the demo's payday banner on real figures; "Gedaan" hides it for the rest of the cycle.
const saveBanner = (lang: Lang, n: NonNullable<TodayInput['saveNudge']>, cycle: Cycle | null): BannerModel => ({
  tone: 'brand',
  title: salaryReceivedSetAside(formatCents(n.cents, { lang, whole: true }), n.goal, lang),
  ...(n.standingDay != null && { sub: standingOrderOn(n.standingDay, lang) }),
  action: t('open-abn-amro', lang),
  openBankApp: true,
  mutedAction: t('done-2', lang),
  dismissKey: 'paydayBannerDismissed',
  ...(cycle && { dismissValue: cycle.start }),
});

function buildSetupChecklist(input: TodayInput, lang: Lang): SetupChecklistModel {
  const raw: Omit<SetupStepModel, 'state'>[] = [
    { key: 'sources', title: t('add-a-source', lang), ...(input.bankConnected ? { value: input.bankConnected } : { sub: t('bank-statement-shop-apps-or-e-mail', lang) }), route: '/settings/sources' },
    { key: 'payday', title: t('set-your-payday-2', lang), ...(input.payday != null ? { value: dayOrdinal(input.payday, lang) } : {}), sheet: 'income' },
    { key: 'backup', title: t('set-up-a-backup-2', lang), ...(input.backup?.set ? { value: t('on', lang) } : { sub: t('required-after-7-days', lang) }), route: '/settings/backup' },
  ];
  // A source with transactions ends the first run, so only a connected bank makes this step done here.
  const isDone = (k: SetupStepModel['key']) => (k === 'payday' ? input.payday != null : k === 'backup' ? !!input.backup?.set : !!input.bankConnected);
  const next = raw.find((r) => !isDone(r.key))?.key;
  const steps = raw.map((r): SetupStepModel => {
    const state = isDone(r.key) ? 'done' : r.key === next ? 'next' : 'open';
    const { action, ...rest } = r;
    return state === 'next' && action ? { ...rest, state, action } : { ...rest, state };
  });
  const done = steps.filter((s) => s.state === 'done').length;
  return { done, total: steps.length, title: t('set-up-kompas', lang), remaining: stepsToGo(steps.length - done, lang), count: stepsDone(done, steps.length, lang), steps };
}

// A consent that ends within 14 days or has ended. A failing or stale bank is not disconnected: it gets no
// banner, the last line says how old its data is (lastSyncAt is the oldest of the banks', not the run's).
function consentBanner(lang: Lang, s: SourceStatus | null | undefined): BannerModel[] {
  if (!s?.renew) return [];
  const base = { action: t('reconnect', lang), renew: s.renew };
  if (s.problem === 'expired') return [{ tone: 'over', title: bankDisconnected(s.name, lang), ...base }];
  if (s.problem === 'consent-soon' && s.consentEnd) return [{ tone: 'tight', title: consentEnds(s.name, s.consentEnd, s.daysLeft ?? 0, lang), ...base }];
  return [];
}

/** "€ 500 a month from Sara is in your plan as income": it opens Plan → Shared, where the two answers are. One at a time. */
const askedBanner = (lang: Lang, asked: readonly PlannedPayment[] = []): BannerModel[] =>
  asked.slice(0, 1).map((p) => ({ tone: 'brand', title: plannedLine(p, lang), sub: t('not-in-left-to-spend-until-you-choose', lang), route: '/plan/shared', action: t('choose', lang) }));

// Banner copy per demo state (task-6-brief.md Step 3), then the data-driven first-run/no-payday banners
// (Phase 1 Task 8 Step 3): import while there are no transactions, payday until it's set, confirm only
// while fixed costs wait for confirmation, bank until a connection exists.
function buildBanners(
  state: string | null,
  cycle: Cycle | null,
  lang: Lang,
  data: { setup: boolean; noPayday: boolean; payday: number | null; backup?: TodayInput['backup']; demo?: boolean; paydayDetected?: TodayInput['paydayDetected']; saveNudge?: TodayInput['saveNudge']; bank?: TodayInput['bank']; asked?: TodayInput['asked'] },
): BannerModel[] {
  // The first run shows the setup checklist instead of banners (§5.1).
  if (state === 'setup') return [];
  if (state === 'nopayday') return [paydayBanner(lang)];
  if (state === 'negative') {
    return [
      { tone: 'over', title: t('income-not-received-yet', lang), sub: cycle ? expectedOn(formatDay(cycle.nextPayday, 'en'), lang) : '', sheet: 'income', action: t('view-2', lang) },
      { tone: 'tight', title: t('bank-not-reachable-your-data-is-from-3-days-ago', lang), sub: t('try-again-later', lang), route: '/settings/diagnostics', action: t('diagnostics', lang) },
    ];
  }
  if (state === 'payday') {
    return [
      { tone: 'info', title: paydayFromSalary(24, lang), sheet: 'income', action: t('change', lang) },
      {
        tone: 'brand',
        title: t('income-received-set-eur-250-aside-for-buffer', lang),
        sub: t('standing-order-on-the-25th', lang),
        action: t('open-abn-amro', lang),
        mutedAction: t('done-2', lang),
      },
    ];
  }
  if (data.setup) return [];
  // First among the banners: without the bank, the figures below stop.
  const consent = consentBanner(lang, data.bank);
  if (data.noPayday) return [...consent, paydayBanner(lang), ...backupBanner(lang, data.backup)];
  const line = !data.demo && data.paydayDetected ? [paydayLineBanner(lang, data.paydayDetected)] : [];
  const nudge = !data.demo && data.saveNudge ? [saveBanner(lang, data.saveNudge, cycle)] : [];
  return [...consent, ...askedBanner(lang, data.asked), ...line, ...nudge, ...backupBanner(lang, data.backup)];
}

// The costs behind one term: the largest first (Sheet/Explain draws four), without the ones that add nothing.
const partsOf = (rows: { id: number; label: string; amountCents: number }[]): LeftPart[] =>
  rows.filter((r) => r.amountCents !== 0).map((r) => ({ id: r.id, label: r.label, cents: r.amountCents })).sort((a, b) => b.cents - a.cents);

/** From the engine's own sums and rows: no second rule here for what counts. */
const leftTermsOf = (q: CycleQuantities, inputs: CycleInputs): LeftTerms => ({
  fixedCents: q.fixedForLeftCents,
  setAsideCents: q.setAsideCents,
  fixedParts: partsOf(q.fixedForLeft),
  yearlyParts: partsOf(inputs.commitments.map((c) => ({ id: c.id, label: c.label, amountCents: reserveOf(c, inputs.cycle) }))),
});

export function buildToday(input: TodayInput): TodayModel {
  const { now, lang, state, payday, cycle } = input;

  let hero: TodayModel['hero'] = null;
  let explain: TodayModel['explain'] = null;
  // Real data: the engine's figure (every variable category, cash, pending purchases), not the sum of whichever categories have a budget row.
  const variableSpentCents = input.variableSpentCents ?? input.budgets.reduce((a, b) => a + b.spentCents, 0);
  if (cycle) {
    const fixedDueCents = input.leftTerms?.fixedCents ?? input.fixed.dueCents + input.fixed.paidCents;
    const provisionsCents = input.leftTerms?.setAsideCents ?? input.provisionsCents ?? 0;
    const instalmentsDueCents = input.instalmentsDueCents ?? 0;
    const { safeCents, perDayCents, perDayEuros } = safeToSpend({
      incomeCents: input.incomeCents,
      fixedDueCents,
      provisionsCents,
      savingsCents: input.savingsCents,
      variableSpentCents,
      instalmentsDueCents,
      cycle,
    });
    hero = { safeCents, perDayEuros, negative: safeCents < 0 };
    explain = {
      incomeCents: input.incomeCents,
      fixedCents: fixedDueCents,
      provisionsCents,
      savingsCents: input.savingsCents,
      variableCents: variableSpentCents,
      instalmentsCents: instalmentsDueCents,
      instalments: input.instalments ?? [],
      freeCents: safeCents,
      perDayCents,
      days: cycle.left,
      ...(input.leftTerms && { fixedParts: input.leftTerms.fixedParts, yearlyParts: input.leftTerms.yearlyParts }),
      ...(input.asked?.length && { asked: input.asked.map((p) => ({ name: whoPays(p), cents: p.amountCents })) }),
    };
  }

  const rulers = cycle
    ? RULER_KEYS.flatMap((key) => {
        const b = input.budgets.find((x) => x.key === key);
        return b ? [{ categoryKey: b.key, label: b.label, spentCents: b.spentCents, limitCents: b.limitCents, status: paceStatus(b.spentCents, b.limitCents, cycle) }] : [];
      })
    : [];

  const rawNext = input.fixed.next;
  const short = rawNext && input.balance && rawNext.amountCents > input.balance.cents ? rawNext.amountCents - input.balance.cents : undefined;
  const next = rawNext
    ? { label: rawNext.label, date: rawNext.date, status: (short !== undefined ? 'over' : 'fine') as 'fine' | 'over', shortCents: short }
    : null;

  // First run and no-payday come from the data, not only from the demo's ?state= overlay: a real, empty
  // database is Screen/Today-FirstRun (no transactions at all), and transactions without a payday are
  // Screen/Today-NoPayday. `latest` is the newest two rows, so it's empty exactly when nothing is stored.
  const setup = state === 'setup' || input.latest.length === 0;
  const noPayday = state === 'nopayday' || (!setup && payday == null);

  return {
    setup,
    payday,
    cycle,
    hero,
    balance: input.balance,
    fixed: { remainingCents: input.fixed.dueCents, foundCents: input.fixed.dueCents + input.fixed.paidCents, next },
    liabilitiesCents: input.liabilitiesCents,
    liabilitiesUnknown: input.liabilitiesUnknown ?? state === 'outstanding-unknown',
    unknownLiability: input.unknownLiability ?? null,
    rulers,
    daily: cycle && hero && input.dailyCents.length
      ? {
          valuesCents: input.dailyCents,
          totalCents: input.dailyCents.reduce((a, v) => a + v, 0),
          averageCents: Math.round(input.dailyCents.reduce((a, v) => a + v, 0) / input.dailyCents.length),
          allowanceCents: hero.perDayEuros * 100,
        }
      : null,
    balanceSeries: input.balanceSeries,
    liabilityParts: input.liabilityParts,
    categories: input.budgets.map((b) => ({ categoryKey: b.key, label: b.label, spentCents: b.spentCents, limitCents: b.limitCents })),
    explain,
    latest: input.latest.map((r) => mapTxRow(r, now, lang)),
    sync: buildSync(input.lastSyncAt, now, lang, state),
    banners: buildBanners(state, cycle, lang, { setup, noPayday, payday, backup: input.backup, demo: input.demo, paydayDetected: input.paydayDetected, saveNudge: input.saveNudge, bank: input.bank, asked: input.asked }),
    showReview: state === 'payday',
    setupChecklist: setup ? buildSetupChecklist(state === 'setup' ? { ...input, payday: input.payday ?? 24, backup: null, bankConnected: null } : input, lang) : null,
    paydayBanner: noPayday,
  };
}

// The payday the detection chose from the salary (settings payday.source = 'detected'), with the main income Change opens.
async function detectedPayday(db: Db, payday: number | null, source: string | undefined): Promise<{ day: number; edit?: IncomeEditRow } | null> {
  if (payday == null || source !== 'detected') return null;
  const main = (await listIncomeSources(db)).find((s) => s.isPrimary);
  return { day: payday, ...(main && { edit: { id: main.id, label: main.label, amountCents: main.amountCents, cadence: main.cadence, anchorDate: main.anchorDate, dayOfMonth: main.dayOfMonth, month: main.month, isPrimary: true } }) };
}

// Performance A: the settings Today reads, in one statement.
const SETTING_KEYS = ['payday', 'lastSyncAt', 'backup.folderUri', 'backup.passphraseSet', 'backupBannerDismissed', 'paydayBannerDismissed', 'householdType', 'firstImportAt', 'payday.source'] as const;

/**
 * Today's model from the database. Performance A: a dozen statements (it was 52) — the settings in one `IN`, the
 * cycle's figures once (loadCycleInputs, whose sums the hero, the explain sheet and the plan totals share), the budgets
 * with their spend in one, the counts in one, the day bars as one GROUP BY, only the open pay-later purchases.
 */
export async function loadToday(db: Db, o: { now: Date; lang: Lang; demo: boolean; state: string | null }): Promise<TodayModel> {
  const { now, lang, demo, state } = o;
  const settings = await getSettings(db, SETTING_KEYS);
  const get = <T,>(k: (typeof SETTING_KEYS)[number]) => (settings.get(k) ?? null) as T | null;
  const payday = get<number>('payday');
  // Real data (Phase 3): the cycle snaps to the salary's actual date, and the income and fixed costs come from the
  // engine — confirmed fixed costs only, each in the cycle it is due. The demo keeps its fixture.
  const dates = demo ? undefined : await salaryDates(db);
  const cycle = payday != null ? cycleFor(payday, now, dates) : null;
  const inputs = cycle ? await loadCycleInputs(db, cycle) : null;
  const q = !demo && inputs ? cycleQuantities(inputs) : null;
  // The two consent frames and those of a household are the data Today with a banner or a line, so they keep its instalment.
  const demoInstalments = demo && (state == null || state === 'outstanding-unknown' || state === 'consent-soon' || state === 'consent-expired' || state.startsWith('shared')) ? DEMO_INSTALMENTS : [];

  const [accounts, budgets, counts, latest, liabilityParts, connections] = await Promise.all([
    listAccounts(db),
    cycle ? listBudgetsWithSpend(db, cycle.start, cycle.end, get<string>('householdType')) : Promise.resolve([]),
    // The demo keeps the prototype's "3 fixed costs" (its fixture's sure candidates); real data counts every one waiting.
    todayCounts(db, cycle),
    listRecentTransactions(db, 2),
    // The bug the audit found: this read every purchase ever made, so the bar drew one segment per paid-off one too.
    demo ? Promise.resolve(state === 'outstanding-unknown' ? [] : TODAY_LIABILITY_PARTS) : listOpenPurchaseParts(db),
    // One read for the first-run bank step and the consent banner.
    demo ? Promise.resolve([]) : listConnectionHeads(db),
  ]);

  // Found/due fixed-cost totals (dueCents + paidCents) don't need a cycle window to be correct — the sum is invariant
  // to where the paid/unpaid split falls (Today-NoPayday's "vaste lasten gevonden" shows this total with no payday set
  // at all). Only `next`'s occurrence math needs a real cycle, and nothing renders `next` when there is no cycle, so a
  // same-day window is a safe placeholder. With the engine's quantities (real data in a cycle) it is not needed.
  const fixedView: FixedDueAndPaid = q ? fixedViewOf(q) : demo && cycle ? DEMO_FIXED_VIEW : await fixedFound(db);
  const incomeCents = q ? q.incomeExpectedCents : inputs?.receivedIncomeCents ?? 0;
  const inBudget = accounts.filter((a) => a.inBudget && a.balanceCents != null);
  const balance = inBudget.length
    ? {
        cents: inBudget.reduce((a, x) => a + (x.balanceCents ?? 0), 0),
        asOf: inBudget.reduce<string | null>((min, x) => (x.balanceAsOf && (!min || x.balanceAsOf < min) ? x.balanceAsOf : min), null) ?? '',
        accounts: inBudget.length,
      }
    : null;
  // Banner 6's input: backups are phone-only (§5.29), and the demo shows the prototype's banners instead.
  const since = demo || runtime.isWeb ? null : await firstImportAt(db, get<string>('firstImportAt'));
  const backup = demo || runtime.isWeb ? null : {
    set: !!get<string>('backup.folderUri') && !!get<boolean>('backup.passphraseSet'),
    days: since ? Math.floor((now.getTime() - Date.parse(since)) / 86_400_000) : 0,
    dismissed: !!get<boolean>('backupBannerDismissed'),
  };
  // Phase 6b (§15.2): the payday banner — the main income's credit in this cycle (newest first in `dates`), the Buffer
  // goal and what already moved to the owner's savings accounts.
  const saveNudge = !demo && cycle ? paydayNudge({
    today: amsterdamDay(now),
    cycleStart: cycle.start,
    salaryDate: dates?.find((d) => d >= cycle.start && d <= cycle.end) ?? null,
    goal: counts.buffer,
    movedCents: counts.buffer ? counts.savingsMovedCents : 0,
    dismissedFor: get<string>('paydayBannerDismissed'),
    payday,
  }) : null;

  return buildToday({
    now,
    lang,
    state,
    payday,
    cycle,
    incomeCents,
    asked: demo ? (state === 'sharedQuestion' ? [DEMO_ASKED] : []) : inputs?.asked,
    variableSpentCents: q?.variableSpentCents,
    // Demo: the prototype's Today (and its unknown-balance frame) subtract the Klarna instalment; the other overlays keep their own figures.
    instalmentsDueCents: q ? q.instalmentsDueCents : demoInstalments.reduce((a, i) => a + i.amountCents, 0),
    instalments: q ? q.instalments : demoInstalments,
    liabilitiesUnknown: counts.liabilitiesUnknown || (demo && state === 'outstanding-unknown'),
    unknownLiability: demo || !counts.liabilitiesUnknown ? null : await firstUnknownLiability(db),
    fixed: fixedView,
    leftTerms: q && inputs ? leftTermsOf(q, inputs) : demo ? { fixedCents: fixedView.dueCents + fixedView.paidCents, setAsideCents: DEMO_SET_ASIDE_CENTS, ...DEMO_LEFT_PARTS } : null,
    budgets,
    savingsCents: counts.savingsCents,
    liabilitiesCents: counts.liabilitiesCents,
    balance,
    latest,
    lastSyncAt: connections.length ? oldestBankSync(connections) : get<string>('lastSyncAt'),
    backup,
    demo,
    saveNudge,
    paydayDetected: demo ? null : await detectedPayday(db, payday, get<string>('payday.source') ?? undefined),
    // First-run checklist (§5.1): the bank step is done once a connection exists.
    bankConnected: latest.length === 0 ? connections[0]?.aspspName ?? null : null,
    bank: demo ? DEMO_TODAY_BANK[state ?? ''] ?? null : todayStatus(connections.map((c) => bankStatus(c, now))),
    // Demo reproduces the prototype's own series (src/data/demo/analytics.ts); real data derives the days from the
    // cycle's transactions and has no balance history yet.
    dailyCents: demo ? analyticsFor(true).daily : cycle ? await dailySpend(db, cycle.start, amsterdamDay(now)) : [],
    balanceSeries: await getBalance7(db, now, demo, balance?.cents ?? null),
    liabilityParts,
  });
}

export function useToday() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.today, demo, state, lang, amsterdamDay(now)], meta: FORMATTED,
    queryFn: (): Promise<TodayModel> => loadToday(getDb(), { now, lang, demo, state }),
  });
}
