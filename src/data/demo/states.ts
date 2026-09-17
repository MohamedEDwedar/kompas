import type { Fixture } from './fixture';

export type DemoState = 'setup' | 'payday' | 'negative' | 'nopayday' | 'empty' | 'processing' | 'failed';

const DEMO_STATES: DemoState[] = ['setup', 'payday', 'negative', 'nopayday', 'empty', 'processing', 'failed'];

export function isDemoState(v: string | null | undefined): v is DemoState {
  return !!v && (DEMO_STATES as string[]).includes(v);
}

const without = (f: Fixture, key: string): Fixture => ({
  ...f,
  settings: (f.settings ?? []).filter((s) => s.key !== key),
});

const withSync = (f: Fixture, at: string): Fixture => ({
  ...f,
  settings: [
    ...(f.settings ?? []).filter((s) => s.key !== 'lastSyncAt'),
    { key: 'lastSyncAt', value: JSON.stringify(at), updatedAt: at },
  ],
});

/*
 * `negative` reproduces Screen/Today-Negative: hero - EUR 84,10, balance EUR 1.296,40 as of three days ago,
 * rent short. Safe-to-spend is income_expected - fixed_due - provisions - savings - variable_spent, so the
 * only lever an overlay has on the hero is variable_spent: one extra debit moves the hero down by its amount.
 * Base hero EUR 412,30 - EUR 496,40 = - EUR 84,10, so the debit is 49640 cents (Garage De Wit, 11 Sep).
 * See the report and docs/DECISIONS.md: the absolute base figure of EUR 412,30 is not reachable from the
 * prototype's own numbers (245000 - 183000 - 16500 - 25000 - 64270 = -43770); the 496,40 delta is.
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

/* The 24 Sep credit and rent debit that open the next cycle for `payday`. */
const PAYDAY_ROWS = [
  {
    id: 901,
    accountId: 1,
    bookingDate: '2026-09-24',
    amountCents: 245000,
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
    bookingDate: '2026-09-24',
    amountCents: -115000,
    descriptionRaw: 'SEPA Overboeking · Woningstichting · Huur september',
    merchantKey: 'woningstichting',
    displayName: 'Huur · Woningstichting',
    categoryId: 11,
    categorySource: 'commitment' as const,
    commitmentId: 1,
    source: 'camt' as const,
    dedupeHash: 'demo-huur-2026-09-24',
    needsReview: 0,
    createdAt: '2026-09-24T06:05:00.000Z',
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
    contracts: [],
    alerts: [],
    calendarEvents: [],
    cashLog: [],
    healthScores: [],
    cycles: [],
    settings: [],
  }),

  // Payday morning, Sunday 27 Sep 2026 (see demoNow): salary in, rent paid, the weekly-review card shows.
  payday: (f) =>
    withSync({ ...f, transactions: [...(f.transactions ?? []), ...PAYDAY_ROWS] }, '2026-09-24T08:02:00.000Z'),

  negative: (f) =>
    withSync(
      {
        ...f,
        transactions: [...(f.transactions ?? []), GARAGE],
        accounts: (f.accounts ?? []).map((a) =>
          a.id === 1 ? { ...a, balanceCents: 129640, balanceAsOf: '2026-09-10' } : a,
        ),
      },
      '2026-09-10T14:00:00.000Z',
    ),

  // No payday set: the hero shows an em dash and only the ABN account counts (EUR 1.812,40).
  nopayday: (f) => ({
    ...without(f, 'payday'),
    accounts: (f.accounts ?? []).map((a) => (a.role === 'current' && a.id !== 1 ? { ...a, inBudget: 0 } : a)),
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
    contracts: [],
    calendarEvents: [],
    cashLog: [],
  }),

  // Scan states: the screens read session.state, the data is unchanged.
  processing: (f) => f,
  failed: (f) => f,
};

export function demoNow(state: DemoState | null): Date {
  // 27 Sep 2026 is a Sunday: payday plus the weekly review card.
  return new Date(state === 'payday' ? '2026-09-27T09:00:00+02:00' : '2026-09-13T12:00:00+02:00');
}
