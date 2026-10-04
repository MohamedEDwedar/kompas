import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { runtime } from '@/platform/runtime';
import { listConnections } from '@/data/repos/bankConnections';
import { reviewDue } from '@/engine/review';
import { useQuery } from '@tanstack/react-query';
import { getDb, type Db } from '@/data/db';
import { listAccounts } from '@/data/repos/accounts';
import { listBudgetsWithSpend, type BudgetWithSpend } from '@/data/repos/budgets';
import { fixedFound, fixedViewOf, type FixedDueAndPaid } from '@/data/repos/commitments';
import { loadCycleInputs } from '@/data/repos/engineInputs';
import { dailySpend, firstImportAt, getSettings, salaryDates, todayCounts } from '@/data/repos/today';
import { listRecentTransactions, type TxRowRaw } from '@/data/repos/transactions';
import { paydayNudge } from '@/engine/payday';
import { listCandidates } from '@/data/repos/candidates';
import { cycleFor, type Cycle } from '@/engine/cycle';
import { cycleQuantities, paceStatus, safeToSpend, type PaceStatus } from '@/engine/budget';
import { useClock } from '@/lib/clock';
import { amsterdamDay, formatDay, formatTime } from '@/lib/dates';
import { daysBetween } from '@/lib/dateMath';
import { t } from '@/i18n';
import { formatCents } from '@/lib/money';
import { dayOrdinal, stepsDone, stepsToGo, expectedOn, foundOnDay, notUpdatedSince, reviewTodo, salaryReceivedSetAside, standingOrderOn, toConfirm as toConfirmText, updatedAt } from '@/i18n/compose';
import { useSession, type Lang } from '@/state/session';
import type { SheetId } from '@/state/overlay';
import type { TxRowModel } from '@/components/TransactionRow';
import { mapTxRow } from './useTransactions';
import { analyticsFor, getBalance7 } from '@/data/repos/analytics';
import { listOpenPurchaseParts } from '@/data/repos/liabilities';
import { DEMO_FIXED_VIEW } from '@/data/demo/shared';
import { TODAY_LIABILITY_PARTS } from '@/data/demo/liabilities';
import { qk } from './queryKeys';
import { dailySpendCents } from '@/engine/daily';
import { FORMATTED } from '@/lib/queryMeta';

export interface BannerModel {
  tone: 'info' | 'tight' | 'over' | 'brand';
  title: string;
  sub?: string;
  route?: string;
  sheet?: SheetId;
  action?: string;
  mutedAction?: string;
  // The muted action persists this setting instead of only toasting (the first-run bank banner's "Later");
  // dismissValue is what it stores (default true; the payday banner stores its cycle's start).
  dismissKey?: 'bankBannerDismissed' | 'backupBannerDismissed' | 'paydayBannerDismissed';
  dismissValue?: string;
  // The action opens the bank's app (DECISIONS #11: the pinned bank's app, Play Store fallback).
  openBankApp?: boolean;
}

// First-run checklist (kompas-ui-spec.md §5.1, 27 Sep 2026): the steps from empty to useful, in order. The next
// step is the first open one and alone carries the primary button; a done step shows its value.
export interface SetupStepModel {
  key: 'import' | 'payday' | 'backup' | 'bank';
  state: 'done' | 'next' | 'open';
  title: string;
  sub?: string;
  value?: string;
  action?: string;
  route?: string;
  sheet?: SheetId;
}
export interface SetupChecklistModel { done: number; total: number; title: string; remaining: string; count: string; steps: SetupStepModel[] }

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
  rulers: { categoryKey: string; label: string; spentCents: number; limitCents: number; status: PaceStatus }[];
  // kompas-ui-spec.md §4 (24 Sep 2026): Today's DayBars (variable spend per cycle day so far), the Saldo
  // sparkline, the Vaste lasten paid-so-far track and the Openstaand split.
  daily: { valuesCents: number[]; totalCents: number; averageCents: number; allowanceCents: number } | null;
  balanceSeries: number[];
  liabilityParts: { name: string; cents: number }[];
  // All variable-category budgets (not just the 3 Today rulers) — HeroExplain's breakdown and Check's
  // category picker (Task 8) need the full set, e.g. "Kleding"/"Overig" which aren't Today rulers.
  categories: { categoryKey: string; label: string; spentCents: number; limitCents: number }[];
  // HeroExplain's line items (Task 8): the same numbers safeToSpend() already combines into `hero`,
  // kept individually here since the sheet shows each one. null exactly when `hero` is (no cycle).
  explain: {
    incomeCents: number;
    fixedCents: number;
    provisionsCents: number;
    savingsCents: number;
    variableCents: number;
    freeCents: number;
    perDayCents: number;
    days: number;
  } | null;
  toConfirm: { fixed: number; receipts: number; receiptId?: number | null };
  latest: TxRowModel[];
  sync: { state: 'ok' | 'syncing' | 'stale' | 'error' | 'never'; text: string };
  banners: BannerModel[];
  showReview: boolean;
  setupChecklist: SetupChecklistModel | null;
  // Phase 6b (§15.6): the ReviewCard — the demo's payday state, or a real Sunday until "Klaar".
  reviewCard: { title: string; sub: string } | null;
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
  variableSpentCents?: number; // the engine's, outside demo; absent: the budgets' sum (the demo's own literal)
  fixed: FixedDueAndPaid;
  budgets: BudgetWithSpend[];
  provisionsCents: number;
  savingsCents: number;
  liabilitiesCents: number;
  balance: { cents: number; asOf: string; accounts: number } | null;
  toConfirm: { fixed: number; receipts: number; receiptId?: number | null };
  latest: TxRowRaw[];
  lastSyncAt: string | null;
  // The owner pressed "Later" on the first-run bank banner (settings.bankBannerDismissed).
  bankBannerDismissed?: boolean;
  // First-run banner 6 (phone only; null on web and in demo): whether a folder and a passphrase are set, the
  // days since the first import, and whether the owner pressed "Later" (honoured for the first 7 days).
  backup?: { set: boolean; days: number; dismissed: boolean } | null;
  // Phase 2: the demo keeps the prototype's banners; real state adds the confirm banner after setup.
  demo?: boolean;
  // The detected main income before a payday is set ("Gevonden: € 3.300 op de 24e"), if any.
  foundIncome?: { cents: number; day: number } | null;
  // Phase 6b (§15.2): what to set aside after the salary arrived (engine/payday.ts paydayNudge), outside demo.
  saveNudge?: { cents: number; goal: string; standingDay: number | null } | null;
  // Phase 6b: this week's review is due (engine/review.ts reviewDue), with the transactions to sort.
  reviewDue?: { todo: number } | null;
  // The connected bank's name, for the first-run checklist (null without a connection, and in demo).
  bankConnected?: string | null;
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
  if (!lastSyncAt) return { state: 'never', text: t('not-updated-yet', lang) };
  const elapsedHours = (now.getTime() - new Date(lastSyncAt).getTime()) / 3_600_000;
  if (elapsedHours > 24) {
    const days = daysBetween(amsterdamDay(new Date(lastSyncAt)), amsterdamDay(now));
    return { state: 'stale', text: notUpdatedSince(days, lang) };
  }
  return { state: 'ok', text: updatedAt(formatTime(lastSyncAt, lang), lang) };
}

// The four first-run banners (Screen/Today-FirstRun). Their demo subs ("Gevonden: € 3.300 op de 24e",
// "14 gevonden") are the prototype's own literals; the data-driven setup/no-payday states below reuse the
// same banners without them.
const importBanner = (lang: Lang): BannerModel => ({ tone: 'info', title: t('import-your-bank-transactions', lang), sub: t('step-1-of-4', lang), route: '/settings/import', action: t('choose-camt-file', lang) });
const paydayBanner = (lang: Lang, sub?: string): BannerModel => ({ tone: 'info', title: t('set-your-payday', lang), sub, sheet: 'income', action: t('set-up', lang) });
const confirmBanner = (lang: Lang, sub: string): BannerModel => ({ tone: 'info', title: t('confirm-your-fixed-costs', lang), sub, route: '/plan/confirm', action: t('view', lang) });
const bankBanner = (lang: Lang): BannerModel => ({ tone: 'info', title: t('connect-your-bank-for-automatic-updates', lang), sub: t('optional', lang), route: '/settings/banks', action: t('connect', lang), mutedAction: t('later', lang), dismissKey: 'bankBannerDismissed' });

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
  const found = input.foundIncome ? foundOnDay(formatCents(input.foundIncome.cents, { lang, whole: true }), input.foundIncome.day, lang) : undefined;
  const raw: Omit<SetupStepModel, 'state'>[] = [
    { key: 'import', title: t('import-transactions', lang), sub: t('camt-053-or-mt940-from-your-bank', lang), action: t('choose-camt-file', lang), route: '/settings/import' },
    { key: 'payday', title: t('set-your-payday-2', lang), ...(input.payday != null ? { value: dayOrdinal(input.payday, lang) } : found ? { sub: found } : {}), sheet: 'income' },
    { key: 'backup', title: t('set-up-a-backup-2', lang), ...(input.backup?.set ? { value: t('on', lang) } : { sub: t('required-after-7-days', lang) }), route: '/settings/backup' },
    { key: 'bank', title: t('connect-your-bank', lang), ...(input.bankConnected ? { value: input.bankConnected } : { sub: t('optional-automatic-updates', lang) }), route: '/settings/banks' },
  ];
  // Import is never done here: the first import ends the first run.
  const isDone = (k: SetupStepModel['key']) => (k === 'payday' ? input.payday != null : k === 'backup' ? !!input.backup?.set : k === 'bank' ? !!input.bankConnected : false);
  const next = raw.find((r) => !isDone(r.key))?.key;
  const steps = raw.map((r): SetupStepModel => {
    const state = isDone(r.key) ? 'done' : r.key === next ? 'next' : 'open';
    const { action, ...rest } = r;
    return state === 'next' && action ? { ...rest, state, action } : { ...rest, state };
  });
  const done = steps.filter((s) => s.state === 'done').length;
  return { done, total: steps.length, title: t('set-up-kompas', lang), remaining: stepsToGo(steps.length - done, lang), count: stepsDone(done, steps.length, lang), steps };
}

// Banner copy per demo state (task-6-brief.md Step 3), then the data-driven first-run/no-payday banners
// (Phase 1 Task 8 Step 3): import while there are no transactions, payday until it's set, confirm only
// while fixed costs wait for confirmation, bank until a connection exists.
function buildBanners(
  state: string | null,
  cycle: Cycle | null,
  lang: Lang,
  data: { setup: boolean; noPayday: boolean; payday: number | null; toConfirmFixed: number; bankBannerDismissed?: boolean; backup?: TodayInput['backup']; demo?: boolean; foundIncome?: TodayInput['foundIncome']; saveNudge?: TodayInput['saveNudge'] },
): BannerModel[] {
  // The first run shows the setup checklist instead of banners (§5.1).
  if (state === 'setup') return [];
  if (state === 'nopayday') return [paydayBanner(lang, t('found-eur-3-300-on-the-24th', lang))];
  if (state === 'negative') {
    return [
      { tone: 'over', title: t('salary-not-received-yet', lang), sub: cycle ? expectedOn(formatDay(cycle.nextPayday, 'en'), lang) : '', sheet: 'income', action: t('view-2', lang) },
      { tone: 'tight', title: t('bank-not-reachable-your-data-is-from-3-days-ago', lang), sub: t('try-again-later', lang), route: '/settings/diagnostics', action: t('diagnostics', lang) },
    ];
  }
  if (state === 'payday') {
    return [
      {
        tone: 'brand',
        title: t('salary-received-set-eur-250-aside-for-buffer', lang),
        sub: t('standing-order-on-the-25th', lang),
        action: t('open-abn-amro', lang),
        mutedAction: t('done-2', lang),
      },
    ];
  }
  if (data.setup) return [];
  const found = data.foundIncome ? foundOnDay(formatCents(data.foundIncome.cents, { lang, whole: true }), data.foundIncome.day, lang) : undefined;
  if (data.noPayday) return [paydayBanner(lang, found), ...backupBanner(lang, data.backup)];
  const nudge = !data.demo && data.saveNudge ? [saveBanner(lang, data.saveNudge, cycle)] : [];
  return [...nudge, ...(!data.demo && data.toConfirmFixed > 0 ? [confirmBanner(lang, toConfirmText(data.toConfirmFixed, lang))] : []), ...backupBanner(lang, data.backup)];
}

export function buildToday(input: TodayInput): TodayModel {
  const { now, lang, state, payday, cycle } = input;

  let hero: TodayModel['hero'] = null;
  let explain: TodayModel['explain'] = null;
  // Real data: the engine's figure (every variable category, cash, pending purchases), not the sum of whichever categories have a budget row.
  const variableSpentCents = input.variableSpentCents ?? input.budgets.reduce((a, b) => a + b.spentCents, 0);
  if (cycle) {
    const fixedDueCents = input.fixed.dueCents + input.fixed.paidCents;
    const { safeCents, perDayCents, perDayEuros } = safeToSpend({
      incomeCents: input.incomeCents,
      fixedDueCents,
      provisionsCents: input.provisionsCents,
      savingsCents: input.savingsCents,
      variableSpentCents,
      cycle,
    });
    hero = { safeCents, perDayEuros, negative: safeCents < 0 };
    explain = {
      incomeCents: input.incomeCents,
      fixedCents: fixedDueCents,
      provisionsCents: input.provisionsCents,
      savingsCents: input.savingsCents,
      variableCents: variableSpentCents,
      freeCents: safeCents,
      perDayCents,
      days: cycle.left,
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
    toConfirm: input.toConfirm,
    latest: input.latest.map((r) => mapTxRow(r, now, lang)),
    sync: buildSync(input.lastSyncAt, now, lang, state),
    banners: buildBanners(state, cycle, lang, { setup, noPayday, payday, toConfirmFixed: input.toConfirm.fixed, bankBannerDismissed: input.bankBannerDismissed, backup: input.backup, demo: input.demo, foundIncome: input.foundIncome, saveNudge: input.saveNudge }),
    showReview: state === 'payday',
    setupChecklist: setup ? buildSetupChecklist(state === 'setup' ? { ...input, payday: input.payday ?? 24, backup: null, bankConnected: null, foundIncome: null } : input, lang) : null,
    reviewCard: state === 'payday'
      ? { title: t('weekly-review-ready', lang), sub: t('2-minutes-4-transactions-to-categorise', lang) }
      : !input.demo && input.reviewDue ? { title: t('weekly-review-ready', lang), sub: reviewTodo(2, input.reviewDue.todo, lang) } : null,
    paydayBanner: noPayday,
  };
}

// Before a payday is set, the detector's main-income candidate names what it found (Phase 2).
async function foundMainIncome(db: Db): Promise<{ cents: number; day: number } | null> {
  const c = (await listCandidates(db, false)).find((x) => x.role === 'primary-income');
  return c ? { cents: c.amountCents, day: c.day } : null;
}

// Performance A: the settings Today reads, in one statement.
const SETTING_KEYS = ['payday', 'lastSyncAt', 'bankBannerDismissed', 'backup.folderUri', 'backup.passphraseSet', 'backupBannerDismissed', 'review.completedWeek', 'paydayBannerDismissed', 'householdType', 'firstImportAt'] as const;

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

  const [accounts, budgets, counts, latest, liabilityParts] = await Promise.all([
    listAccounts(db),
    cycle ? listBudgetsWithSpend(db, cycle.start, cycle.end, get<string>('householdType')) : Promise.resolve([]),
    // The demo keeps the prototype's "3 fixed costs" (its fixture's sure candidates); real data counts every one waiting.
    todayCounts(db, cycle, { onlySure: demo }),
    listRecentTransactions(db, 2),
    // The bug the audit found: this read every purchase ever made, so the bar drew one segment per paid-off one too.
    demo ? Promise.resolve(TODAY_LIABILITY_PARTS) : listOpenPurchaseParts(db),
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
    variableSpentCents: q?.variableSpentCents,
    fixed: fixedView,
    budgets,
    provisionsCents: counts.provisionsCents,
    savingsCents: counts.savingsCents,
    liabilitiesCents: counts.liabilitiesCents,
    balance,
    toConfirm: { fixed: counts.commitmentsToConfirm, receipts: counts.receiptsToConfirm, receiptId: counts.firstReceiptId },
    latest,
    lastSyncAt: get<string>('lastSyncAt'),
    bankBannerDismissed: !!get<boolean>('bankBannerDismissed'),
    backup,
    demo,
    foundIncome: !demo && payday == null ? await foundMainIncome(db) : null,
    saveNudge,
    // First-run checklist (§5.1): the bank step is done once a connection exists.
    bankConnected: !demo && latest.length === 0 ? (await listConnections(db, now)).find((c) => c.status !== 'revoked')?.aspspName ?? null : null,
    reviewDue: !demo && reviewDue(amsterdamDay(now), get<string>('review.completedWeek')) ? { todo: counts.needsReviewTx } : null,
    // Demo reproduces the prototype's own series (src/data/demo/analytics.ts); real data derives the days from the
    // cycle's transactions and has no balance history yet.
    dailyCents: demo ? analyticsFor(true).daily : cycle ? await dailySpend(db, cycle.start, amsterdamDay(now)) : [],
    balanceSeries: await getBalance7(db, now, demo),
    liabilityParts,
  });
}

export function useToday() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.today, demo, state, lang], meta: FORMATTED,
    queryFn: (): Promise<TodayModel> => loadToday(getDb(), { now, lang, demo, state }),
  });
}
