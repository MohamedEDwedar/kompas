import type { Fixture } from './fixture';

export type DemoState = 'setup' | 'payday' | 'negative' | 'nopayday' | 'empty' | 'processing' | 'failed' | 'household' | 'shared'
  | 'missing' | 'price-rise' | 'budget' | 'settled' | 'shareEnded' | 'consent-soon' | 'consent-expired' | 'status' | 'nomonth';

const DEMO_STATES: DemoState[] = ['setup', 'payday', 'negative', 'nopayday', 'empty', 'processing', 'failed', 'household', 'shared', 'missing', 'price-rise', 'budget', 'settled', 'shareEnded', 'consent-soon', 'consent-expired', 'status', 'nomonth'];

export function isDemoState(v: string | null | undefined): v is DemoState {
  return !!v && (DEMO_STATES as string[]).includes(v);
}

const without = (f: Fixture, key: string): Fixture => ({
  ...f,
  settings: (f.settings ?? []).filter((s) => s.key !== key),
});

// The Inbox frames of Clarity C10 show their own rows only, unread, this morning (07:10Z is 09:10 in Amsterdam).
// `day`: an earlier one, read then (the C8 frames).
const inboxOnly = (f: Fixture, rows: { kind: string; payload: object; at: string; severity?: 'warn'; day?: string }[]): Fixture => ({
  ...f,
  alerts: rows.map((r, i) => {
    const createdAt = `${r.day ?? '2026-09-13'}T${r.at}:00.000Z`;
    return { id: 901 + i, kind: r.kind, dedupeKey: `demo:${r.kind}:${i}`, payloadJson: JSON.stringify(r.payload), severity: r.severity ?? 'info', createdAt, ...(r.day && { acknowledgedAt: createdAt }) };
  }),
});
const budgetAlert = (percent: number, spentCents: number, at: string, severity?: 'warn') =>
  ({ kind: 'budget_alert', payload: { label: 'Groceries', percent, spentCents, limitCents: 40000, route: '/money/category/boodschappen' }, at, severity });

const withSync = (f: Fixture, at: string): Fixture => ({
  ...f,
  settings: [
    ...(f.settings ?? []).filter((s) => s.key !== 'lastSyncAt'),
    { key: 'lastSyncAt', value: JSON.stringify(at), updatedAt: at },
  ],
});

/*
 * `negative` reproduces Screen/Today-Negative: hero - EUR 84,10, balance EUR 940,00 as of three days ago,
 * rent short (1.150 - 940 = EUR 210, which the Fixed costs tile derives). Safe-to-spend is income_expected - fixed_due - provisions - savings - variable_spent, so the
 * only lever an overlay has on the hero is variable_spent: one extra debit moves the hero down by its amount.
 * Base hero EUR 412,30 - EUR 496,40 = - EUR 84,10, so the debit is 49640 cents (Garage De Wit, 11 Sep).
 * Base salary is 330000 (ruling A): 330000 - 183000 - 16500 - 25000 - 64270 = 41230.
 */
const GARAGE = {
  id: 900,
  accountId: 1,
  bookingDate: '2026-09-11',
  amountCents: -49640,
  descriptionRaw: 'SEPA Overboeking · Garage De Wit · reparatie koppeling',
  merchantKey: 'garage de wit',
  displayName: 'Garage De Wit',
  categoryId: 7,
  categorySource: 'manual' as const,
  source: 'camt' as const,
  dedupeHash: 'demo-garage',
  needsReview: 0,
  createdAt: '2026-09-11T10:00:00.000Z',
};

/*
 * `payday` opens the next cycle (24 Sep - 23 Oct) on Sunday 27 Sep: the salary credit, one small variable debit,
 * and the balance that follows from both. Engine result: 330000 - 183000 - 16500 - 25000 - 5000 = 100500 over
 * 31 days = EUR 32 per day, which is what Screen/Today-Payday shows.
 */
const PAYDAY_ROWS = [
  {
    id: 901,
    accountId: 1,
    bookingDate: '2026-09-24',
    amountCents: 330000,
    descriptionRaw: 'SEPA Salarisbetaling · Werkgever B.V. · Salaris september',
    merchantKey: 'werkgever b.v.',
    displayName: 'Werkgever B.V.',
    categoryId: 8,
    categorySource: 'rule' as const,
    incomeSourceId: 1,
    source: 'camt' as const,
    dedupeHash: 'demo-salaris-2026-09-24',
    needsReview: 0,
    createdAt: '2026-09-24T06:02:00.000Z',
  },
  {
    id: 902,
    accountId: 1,
    bookingDate: '2026-09-25',
    amountCents: -5000,
    descriptionRaw: 'BEA, Betaalpas · BAKKERIJ VAN DIJK VEGHEL',
    merchantKey: 'bakkerij van dijk',
    displayName: 'Bakkerij Van Dijk',
    categoryId: 7,
    categorySource: 'manual' as const,
    source: 'camt' as const,
    dedupeHash: 'demo-bakkerij-2026-09-25',
    needsReview: 0,
    createdAt: '2026-09-25T09:10:00.000Z',
  },
];

export const states: Record<DemoState, (f: Fixture) => Fixture> = {
  // First run: nothing imported yet, no payday, no plan. Screen/Today-FirstRun and Screen/Plan-FirstRun.
  setup: (f) => ({
    ...without(f, 'payday'),
    transactions: [],
    receipts: [],
    receiptItems: [],
    commitments: [],
    budgets: [],
    goals: [],
    provisions: [],
    wishlist: [],
    liabilities: [],
    liabilityPurchases: [],
    alerts: [],
    calendarEvents: [],
    cashLog: [],
    healthScores: [],
    cycles: [],
    settings: [],
    shareHousehold: [],
    shareMembers: [],
  }),

  // Payday, Sunday 27 Sep 2026 (see demoNow): salary in.
  payday: (f) =>
    withSync(
      {
        ...f,
        transactions: [...(f.transactions ?? []), ...PAYDAY_ROWS],
        accounts: (f.accounts ?? []).map((a) =>
          a.id === 1 ? { ...a, balanceCents: (a.balanceCents ?? 0) + 325000, balanceAsOf: '2026-09-27' } : a,
        ),
      },
      '2026-09-27T07:00:00.000Z',
    ),

  negative: (f) =>
    withSync(
      {
        ...f,
        transactions: [...(f.transactions ?? []), GARAGE],
        // Both in-budget accounts are three days stale; together they are the screen's EUR 940,00.
        accounts: (f.accounts ?? []).map((a) =>
          a.id === 1
            ? { ...a, balanceCents: 94000, balanceAsOf: '2026-09-10' }
            : a.id === 3
              ? { ...a, balanceCents: 0, balanceAsOf: '2026-09-10' }
              : a,
        ),
      },
      '2026-09-10T14:00:00.000Z',
    ),

  // No payday set: the hero shows an em dash. Screen/Today-NoPayday's EUR 1.812,40 is the ABN row on its
  // own (account 1) — this state's story is "just connected, budget scope not set up yet", so bunq
  // (account 3) isn't marked in-budget here even though the base fixture has it in budget.
  nopayday: (f) => ({
    ...without(f, 'payday'),
    accounts: (f.accounts ?? []).map((a) => (a.id === 3 ? { ...a, inBudget: 0 } : a)),
  }),

  empty: (f) => ({
    ...f,
    transactions: [],
    receipts: [],
    receiptItems: [],
    alerts: [],
    commitments: [],
    budgets: [],
    goals: [],
    provisions: [],
    wishlist: [],
    liabilities: [],
    liabilityPurchases: [],
    calendarEvents: [],
    cashLog: [],
    shareHousehold: [],
    shareMembers: [],
  }),

  missing: (f) => inboxOnly(f, [{ kind: 'commitment_missing', payload: { label: 'Netflix', pair: 'demo', commitmentId: 9 }, at: '07:10' }]),
  'price-rise': (f) => inboxOnly(f, [{ kind: 'commitment_price_rise', payload: { label: 'Netflix', fromCents: 1399, toCents: 1599, commitmentId: 9 }, at: '07:10' }]),
  budget: (f) => inboxOnly(f, [budgetAlert(80, 32000, '07:10'), budgetAlert(95, 38000, '07:05'), budgetAlert(100, 40000, '07:00', 'warn')]),
  // Clarity C8: money that came in and may settle up, and what was recorded by itself; a shared cost that was paid after all, one whose end nobody saw, and one that ended.
  settled: (f) => inboxOnly(f, [
    { kind: 'settle_question', payload: { name: 'Sara', cents: 8640, day: '2026-09-12', from: 'S. Jansen', route: '/plan/shared' }, at: '07:12' },
    { kind: 'settle_recorded', payload: { name: 'Sara', cents: 4500, route: '/plan/shared' }, at: '07:12', day: '2026-09-02' },
  ]),
  shareEnded: (f) => inboxOnly(f, [
    { kind: 'share_again_question', payload: { label: 'Netflix', day: '2026-09-12', route: '/plan/fixed/9' }, at: '07:12' },
    { kind: 'share_end_question', payload: { label: 'Ziggo', route: '/plan/fixed/8' }, at: '07:10' },
    { kind: 'share_twice_question', payload: { label: 'Rent', name: 'Sara', out: true, route: '/plan/shared' }, at: '07:08' },
    { kind: 'share_ended', payload: { label: 'Netflix', cadence: 'monthly', route: '/plan/fixed/9' }, at: '07:10', day: '2026-08-14' },
  ]),
  // The consent banners and the Sources statuses are not rows: src/data/demo/sourceStatus.ts.
  'consent-soon': (f) => f,
  'consent-expired': (f) => f,
  status: (f) => f,
  // Clarity C6, a month nobody knows: the yearly Holiday (fixed cost 15) and the Holiday allowance (income 2).
  nomonth: (f) => ({
    ...f,
    commitments: (f.commitments ?? []).map((c) => (c.id === 15 ? { ...c, dueMonth: null } : c)),
    incomeSources: (f.incomeSources ?? []).map((s) => (s.id === 2 ? { ...s, month: null, dayOfMonth: null } : s)),
  }),

  // Scan states: the screens read session.state, the data is unchanged.
  processing: (f) => f,
  failed: (f) => f,
  // Household sharing S2: the fixed cost's own frames. `household` only shows the "Mark as shared" entry (the screens read session.state); `shared`
  // has Huur split 50 / 50 with Sara, which the Plan rows, the detail and the engine then read like any real split.
  household: (f) => f,
  shared: (f) => ({
    ...f,
    shareSplits: [{ id: 1, shareId: 'c1d2e3f4a5b60718293a4b5c6d7e8f90', kind: 'commitment', attachedId: 1, label: 'Huur', amountCents: 115000, payerId: '0a1b2c3d4e5f60718293a4b5c6d7e8f9', mode: 'equal', since: '2026-08-01', cadence: 'monthly', dueDay: 24, dueMonth: null, categoryKey: 'wonen', updatedAt: '2026-09-13T12:00:00.000Z' }],
  }),
};

export function demoNow(state: DemoState | null): Date {
  // 27 Sep 2026 is a Sunday: payday.
  return new Date(state === 'payday' ? '2026-09-27T09:00:00+02:00' : '2026-09-13T14:10:00+02:00');
}
