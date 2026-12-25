import { fixture, type Fixture } from '@/data/demo/fixture';
import type { TxRowRaw } from '@/data/repos/transactions';
import { SENDERS } from '@/data/demo/senders';
import { estimateOf, isFixedType } from '@/engine/fixedContract';
import { parseDetected, type CommitmentDetailRow } from '@/data/repos/commitments';
import { savedCentsOf } from '@/data/repos/goals';
import { LIABILITY_PURCHASES } from '@/data/demo/liabilities';
import { cycleFor } from '@/engine/cycle';
import { DEMO_NOW } from '@/lib/clock';

/**
 * Turns the fixture's raw insert-shaped arrays into the shapes the repos above would return, so a pure
 * buildX() can be tested without a database. Mirrors Stage 0's own fixture.test.ts filters (same cycle
 * window, same "variable spend excludes commitment rows" rule) rather than re-deriving them differently
 * here. Moved from src/hooks/__tests__/useToday.test.ts (D2 task-5-brief.md ruling B) and extended with
 * the Plan/Insights fields src/hooks/__tests__/plan.test.ts and insights.test.ts need — every builder's
 * own *Input interface only reads the subset of fields it needs, so returning one big superset object is
 * safe (structural typing, no excess-property check on a spread).
 */
export function fixtureViews(f: Fixture) {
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
      commitmentLabel: commitment?.confirmed ? commitment.label : null, // repos/transactions.ts: confirmed only
      receiptId: t.receiptId ?? null,
      needsReview: !!t.needsReview,
      refunded: t.refundedAt != null,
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
  // The yearly costs are estimates (Clarity C6): set aside for, never due, so not in the fixed sum.
  const yearly = activeCommitments.filter((c) => c.cadence === 'yearly' && estimateOf(c.merchantKey ?? null, c.detectedJson ?? null));
  const dueTotal = activeCommitments.filter((c) => !yearly.includes(c)).reduce((a, c) => a + c.amountCents, 0);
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

  const latest = [...f.transactions!]
    .sort((a, b) => (b.bookingDate! === a.bookingDate! ? b.id! - a.id! : b.bookingDate!.localeCompare(a.bookingDate!)))
    .slice(0, 2)
    .map(toRaw);

  const lastSyncAt = JSON.parse(f.settings!.find((s) => s.key === 'lastSyncAt')!.value) as string;
  const payday = Number(JSON.parse(f.settings!.find((s) => s.key === 'payday')!.value));

  // Full active-commitment detail (task-5-fix1.md ruling R1): the SAME shape
  // src/data/repos/commitments.ts's listCommitmentDetails() returns (CommitmentDetailRow), built with its
  // exported parseDetected() rather than a second, separately-maintained JSON.parse — so this fixture view
  // and the real hook query can't quietly diverge. Ordered the same way the repo's ORDER BY does:
  // categoryId, then sortOrder (all demo rows carry one), then id.
  const commitments: CommitmentDetailRow[] = [...activeCommitments]
    .sort((a, b) => (a.categoryId - b.categoryId) || ((a.sortOrder ?? Infinity) - (b.sortOrder ?? Infinity)) || (a.id! - b.id!))
    .map((c) => {
      const cat = categoriesById.get(c.categoryId)!;
      const { seen, lastSeenIso } = parseDetected(c.detectedJson ?? null);
      return {
        id: c.id!,
        label: c.label,
        amountCents: c.amountCents,
        cadence: c.cadence,
        dueDay: c.dueDay ?? 1,
        categoryKey: cat.key!,
        categoryLabel: cat.name!,
        confirmed: !!c.confirmed,
        detectedSeen: seen,
        lastSeenIso,
        showInFixed: c.showInFixed !== 0,
        provider: c.provider ?? null,
        type: isFixedType(c.type) ? c.type : null,
        startDate: c.startDate ?? null,
        endDate: c.endDate ?? null,
        noticeDays: c.noticeDays ?? null,
        notes: c.notes ?? null,
        amountUnknown: !!c.amountUnknown,
        ...(c.dueMonth != null && { dueMonth: c.dueMonth }),
        ...(c.reserveCents != null && { reserveCents: c.reserveCents }),
        ...(estimateOf(c.merchantKey ?? null, c.detectedJson ?? null) && { estimate: true as const }),
      };
    });

  const goals = f.goals!.map((g) => ({
    id: g.id!,
    label: g.label,
    targetCents: g.targetCents,
    monthlyContributionCents: g.monthlyContributionCents,
    deadline: g.deadline ?? null,
    savingsAccountShort: g.savingsAccountId != null ? (accountsById.get(g.savingsAccountId)?.name ?? '').split(' ').pop() ?? '' : '',
    manualBalanceCents: g.manualBalanceCents ?? 0,
    savedCents: savedCentsOf({ isBuffer: g.isBuffer ?? 0, manualBalanceCents: g.manualBalanceCents ?? null, accountConnectionId: g.savingsAccountId != null ? (accountsById.get(g.savingsAccountId)?.connectionId ?? null) : null, accountBalanceCents: g.savingsAccountId != null ? (accountsById.get(g.savingsAccountId)?.balanceCents ?? null) : null }),
    isBuffer: !!g.isBuffer,
  }));

  // Screen/PlanProvisions, until Clarity C6 Task 12 removes it: its three cost rows (ids 1-3, the last one "not covered") and their dots on the month strip, from the yearly costs.
  const provisions = yearly.map((c, n) => ({
    id: n + 1,
    label: c.label,
    annualAmountCents: c.amountCents,
    monthlySetAsideCents: c.reserveCents!,
    nextDue: `2027-${String(c.dueMonth).padStart(2, '0')}-01`,
    covered: n < 2,
    kind: 'kosten' as const,
  }));

  const calendarEvents = [
    ...(f.calendarEvents ?? []).map((e) => ({
      id: e.id!,
      label: e.label,
      month: e.month,
      day: e.day ?? null,
      typicalAmountCents: e.typicalAmountCents ?? null,
      kind: e.kind,
      showInProvisions: e.showInProvisions !== 0,
    })),
    ...yearly.map((c, n) => ({ id: 100 + n, label: c.label, month: c.dueMonth!, day: null, typicalAmountCents: c.amountCents, kind: 'cost' as const, showInProvisions: true })),
  ];

  const incomeSources = (f.incomeSources ?? []).map((s) => {
    const detected = s.detectedJson ? (JSON.parse(s.detectedJson) as { seen?: number }) : null;
    return {
      id: s.id!,
      label: s.label,
      amountCents: s.amountCents,
      cadence: s.cadence,
      dayOfMonth: s.dayOfMonth ?? null,
      month: s.month ?? null,
      isPrimary: !!s.isPrimary,
      confirmed: !!s.confirmed,
      detectedSeen: detected?.seen ?? null,
      initials: s.initials ?? null,
    };
  });

  // "Gezien" list (Screen/PlanIncome): every income-source credit, summed per date (24 May combines
  // salary + Vakantiegeld into € 4.410,00), most recent first — task-5-fix1.md ruling R4's 4 rows.
  const incomeByDate = new Map<string, number>();
  for (const t of f.transactions!) {
    if (t.incomeSourceId == null) continue;
    incomeByDate.set(t.bookingDate!, (incomeByDate.get(t.bookingDate!) ?? 0) + t.amountCents!);
  }
  const incomeSeen = [...incomeByDate.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([date, cents]) => ({ date, cents }));

  const wishlist = (f.wishlist ?? []).map((w) => ({
    id: w.id!,
    label: w.label,
    amountCents: w.amountCents,
    categoryKey: w.categoryId != null ? categoriesById.get(w.categoryId)?.key ?? null : null,
    decideAfter: w.decideAfter,
    status: w.status,
    createdAt: w.createdAt,
  }));

  const liabilities = (f.liabilities ?? []).map((l) => ({
    id: l.id!,
    label: l.label,
    initials: l.initials ?? null,
    openingBalanceCents: l.openingBalanceCents,
    currentBalanceCents: l.currentBalanceCents,
    instalmentCents: l.instalmentCents ?? null,
    dueDay: l.dueDay ?? null,
    provider: l.provider,
    balanceSource: 'derived' as const,
    lastPayment: null,
    nextDue: null,
    paths: { bank: true, mail: true },
  }));

  // PlanLiabilities' "Aankopen" list — the same demo literal src/data/repos/liabilities.ts's
  // listLiabilityPurchases() serves (no `purchases` table exists yet; task-5-fix1.md ruling R5).
  const liabilityPurchases = LIABILITY_PURCHASES;

  return {
    state: null,
    demo: true,
    payday,
    incomeCents,
    incomeSourceCount: (f.incomeSources ?? []).filter((s) => s.active !== 0).length,
    // useToday's `fixed` and useFixed's `due` are two independent hook fetches that happen to call the
    // same repo function with the same cycle in production (fixedDueAndPaid) — kept as two distinct
    // object literals here, not one shared reference, so each mirrors its own real query.
    fixed: { dueCents: dueTotal - paidCents, paidCents, next: { ...next } },
    due: { dueCents: dueTotal - paidCents, paidCents, next: { ...next } },
    // The full Cycle useToday computes (cycleFor at the demo clock) — the same 24 Aug - 23 Sep window
    // the fixed cycleStart/cycleEnd above spell out; builders that only read start/end see the same values.
    cycle: cycleFor(payday, DEMO_NOW),
    budgetsTotalCents: budgets.reduce((a, b) => a + b.limitCents, 0),
    budgets,
    provisionsCents: yearly.reduce((a, c) => a + c.reserveCents!, 0),
    savingsCents: f.goals!.reduce((a, g) => a + g.monthlyContributionCents, 0),
    liabilitiesCents: f.liabilities!.reduce((a, l) => a + l.currentBalanceCents, 0),
    balance,
    toConfirm: { fixed: toConfirmFixed },
    latest,
    lastSyncAt,
    commitments,
    senders: SENDERS,
    goals,
    provisions,
    calendarEvents,
    incomeSources,
    incomeSeen,
    wishlist,
    liabilities,
    liabilityPurchases,
  };
}
