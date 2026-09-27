import type { AlertContext } from '@/services/alerts/types';

// An empty-ish context for Sunday 13 Sep 2026: payday 24, cycle 24 Aug – 23 Sep (day 21 of 31), € 23 a day.
export function base(o: Partial<AlertContext> = {}): AlertContext {
  return {
    now: new Date('2026-09-13T12:00:00+02:00'),
    today: '2026-09-13',
    payday: 24,
    cycle: { start: '2026-08-24', end: '2026-09-23', days: 31, elapsed: 21, left: 11, nextPayday: '2026-09-24' },
    balanceCents: 205255,
    safeCents: 41230,
    perDayCents: 2300,
    perDayEuros: 23,
    daysLeft: 11,
    fixedRemainingCents: 115000,
    fixedCoveredToday: true,
    commitments: [],
    primaryIncome: null,
    goal: null,
    pace: [],
    leaks: [],
    newCandidates: [],
    missingCommitments: [],
    newTransactions: [],
    wishes: [],
    contracts: [],
    liabilities: [],
    calendar: [],
    bankSessions: [],
    receiptsNeedingReview: [],
    failingSources: [],
    lastBankSyncAt: null,
    closedCycle: null,
    weeklyReview: null,
    ...o,
  };
}
