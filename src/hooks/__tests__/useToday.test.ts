import { buildToday, type TodayInput } from '../useToday';
import { fixture, type Fixture } from '@/data/demo/fixture';
import { DEMO_NOW } from '@/lib/clock';
import { updatedAt } from '@/i18n/compose';
import type { TxRowRaw } from '@/data/repos/transactions';

/**
 * Turns the fixture's raw insert-shaped arrays into the shapes the repos above would return, so buildToday
 * can be tested without a database. Mirrors Stage 0's own fixture.test.ts filters (same cycle window,
 * same "variable spend excludes commitment rows" rule) rather than re-deriving them differently here.
 */
function fixtureViews(f: Fixture): Omit<TodayInput, 'now' | 'lang'> {
  const categoriesById = new Map(f.categories!.map((c) => [c.id!, c]));
  const commitmentsById = new Map(f.commitments!.map((c) => [c.id!, c]));
  const accountsById = new Map(f.accounts!.map((a) => [a.id!, a]));

  const cycleStart = '2026-08-24';
  const cycleEnd = '2026-09-23';
  const inCycle = (d: string) => d >= cycleStart && d <= cycleEnd;

  const toRaw = (t: Fixture['transactions'] extends (infer U)[] | undefined ? U : never): TxRowRaw => {
    const category = t.categoryId != null ? categoriesById.get(t.categoryId) : undefined;
    const commitment = t.commitmentId != null ? commitmentsById.get(t.commitmentId) : undefined;
    const account = accountsById.get(t.accountId!);
    return {
      id: t.id!,
      bookingDate: t.bookingDate!,
      amountCents: t.amountCents!,
      displayName: t.displayName ?? t.descriptionRaw!,
      descriptionRaw: t.descriptionRaw!,
      merchantKey: t.merchantKey!,
      categoryId: t.categoryId ?? null,
      categoryKey: category?.key ?? null,
      categoryLabel: category?.name ?? null,
      categoryKind: category?.kind ?? null,
      commitmentId: t.commitmentId ?? null,
      commitmentLabel: commitment?.label ?? null,
      receiptId: t.receiptId ?? null,
      needsReview: !!t.needsReview,
      externalRef: t.externalRef ?? null,
      source: t.source!,
      accountId: t.accountId!,
      accountShort: (account?.name ?? '').split(' ')[0] ?? '',
      incomeSourceId: t.incomeSourceId ?? null,
    };
  };

  const spentByCategory = (categoryId: number) =>
    f
      .transactions!.filter(
        (t) => t.categoryId === categoryId && t.amountCents! < 0 && t.commitmentId == null && inCycle(t.bookingDate!),
      )
      .reduce((a, t) => a - t.amountCents!, 0);
  const budgets = f.budgets!.map((b) => {
    const c = categoriesById.get(b.categoryId)!;
    return { categoryId: b.categoryId, key: c.key!, label: c.name!, limitCents: b.limitCents, spentCents: spentByCategory(b.categoryId), referenceCents: b.referenceCents ?? null, medianCents: b.medianCents ?? null };
  });

  const paidCommitmentIds = new Set(f.transactions!.filter((t) => t.commitmentId != null && inCycle(t.bookingDate!)).map((t) => t.commitmentId!));
  const activeCommitments = f.commitments!.filter((c) => c.active);
  const dueTotal = activeCommitments.reduce((a, c) => a + c.amountCents, 0);
  const paidCents = activeCommitments.filter((c) => paidCommitmentIds.has(c.id!)).reduce((a, c) => a + c.amountCents, 0);
  // Only Huur (id 1) has no matching in-cycle debit; its occurrence for *this* cycle is the next payday
  // (docs/DECISIONS.md ruling C), proven against the real migration in src/data/repos/__tests__/repos.test.ts.
  const next = { label: 'Huur', date: '2026-09-24', amountCents: 115000 };

  const incomeCents = f.transactions!.filter((t) => t.incomeSourceId != null && inCycle(t.bookingDate!)).reduce((a, t) => a + t.amountCents!, 0);

  const inBudgetAccounts = f.accounts!.filter((a) => a.inBudget);
  const balance = {
    cents: inBudgetAccounts.reduce((a, x) => a + (x.balanceCents ?? 0), 0),
    asOf: inBudgetAccounts.reduce<string | null>((min, x) => (x.balanceAsOf && (!min || x.balanceAsOf < min) ? x.balanceAsOf : min), null) ?? '',
    accounts: inBudgetAccounts.length,
  };

  const toConfirmFixed = f.commitments!.filter((c) => c.confirmed === 0 && c.active && c.detectedJson && (JSON.parse(c.detectedJson) as { sure?: boolean }).sure === true).length;
  const toConfirmReceipts = f.receipts!.filter((r) => r.status !== 'confirmed').length;

  const latest = [...f.transactions!]
    .sort((a, b) => (b.bookingDate! === a.bookingDate! ? b.id! - a.id! : b.bookingDate!.localeCompare(a.bookingDate!)))
    .slice(0, 2)
    .map(toRaw);

  const inboxUnread = f.alerts!.filter((a) => a.acknowledgedAt == null).length;
  const lastSyncAt = JSON.parse(f.settings!.find((s) => s.key === 'lastSyncAt')!.value) as string;
  const payday = Number(JSON.parse(f.settings!.find((s) => s.key === 'payday')!.value));

  return {
    state: null,
    payday,
    incomeCents,
    fixed: { dueCents: dueTotal - paidCents, paidCents, next },
    budgets,
    provisionsCents: f.provisions!.reduce((a, p) => a + p.monthlySetAsideCents, 0),
    savingsCents: f.goals!.reduce((a, g) => a + g.monthlyContributionCents, 0),
    liabilitiesCents: f.liabilities!.reduce((a, l) => a + l.currentBalanceCents, 0),
    balance,
    toConfirm: { fixed: toConfirmFixed, receipts: toConfirmReceipts },
    latest,
    inboxUnread,
    lastSyncAt,
  };
}

test('buildToday reproduces the Today reference figures', () => {
  const m = buildToday({ ...fixtureViews(fixture), now: DEMO_NOW, lang: 'nl' });
  expect(m.hero?.safeCents).toBe(41230);
  expect(m.cycle?.left).toBe(11);
  // HeroExplain's breakdown (Task 8): the same figures safeToSpend() already combines into `hero`.
  expect(m.explain).toEqual({ incomeCents: 330000, fixedCents: 183000, provisionsCents: 16500, savingsCents: 25000, variableCents: 64270, freeCents: 41230, perDayCents: 3748, days: 11 });
  expect(m.categories.find((c) => c.categoryKey === 'kleding')).toEqual({ categoryKey: 'kleding', label: 'Kleding', spentCents: 9600, limitCents: 15000 });
  expect(m.rulers.map((r) => r.status)).toEqual(['fine', 'over', 'fine']);
  expect(m.latest).toHaveLength(2);
  expect(m.toConfirm).toEqual({ fixed: 3, receipts: 2 });
});

// buildToday must never read the session store itself — sync.text (like every other translated string on
// the model) comes only from the `lang` argument it was called with (ruling H: 12:02Z -> 14:02 local).
test('buildToday resolves sync.text from its lang argument, not the session store', () => {
  const base = fixtureViews(fixture);
  expect(buildToday({ ...base, now: DEMO_NOW, lang: 'nl' }).sync.text).toBe(updatedAt('14:02', 'nl'));
  expect(buildToday({ ...base, now: DEMO_NOW, lang: 'en' }).sync.text).toBe(updatedAt('14:02', 'en'));
});
