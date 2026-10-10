import { paydayNudge } from '../payday';

// Phase 6b Task 7 (§15.2 pay-yourself-first): Today's "Inkomen ontvangen. Zet € 250 apart voor Buffer." banner.
const base = { today: '2026-08-25', cycleStart: '2026-08-24', salaryDate: '2026-08-24', goal: { label: 'Buffer', monthlyCents: 25000 }, movedCents: 0, dismissedFor: null, payday: 24 };

test('from payday until the transfer is seen, at most 3 days, with the standing-order day after payday', () => {
  expect(paydayNudge(base)).toEqual({ cents: 25000, goal: 'Buffer', standingDay: 25 });
  expect(paydayNudge({ ...base, today: '2026-08-27' })).not.toBeNull();
  expect(paydayNudge({ ...base, today: '2026-08-28' })).toBeNull(); // overdue: savings_not_moved takes over
  expect(paydayNudge({ ...base, movedCents: 25000 })).toBeNull();
  expect(paydayNudge({ ...base, movedCents: 10000 })).toEqual({ cents: 15000, goal: 'Buffer', standingDay: 25 });
});

test('no banner without a salary this cycle, a goal to fill, or once dismissed this cycle', () => {
  expect(paydayNudge({ ...base, salaryDate: null })).toBeNull();
  expect(paydayNudge({ ...base, salaryDate: '2026-08-20' })).toBeNull(); // previous cycle
  expect(paydayNudge({ ...base, goal: null })).toBeNull();
  expect(paydayNudge({ ...base, goal: { label: 'Buffer', monthlyCents: 0 } })).toBeNull();
  expect(paydayNudge({ ...base, dismissedFor: '2026-08-24' })).toBeNull();
  expect(paydayNudge({ ...base, dismissedFor: '2026-07-24' })).not.toBeNull();
  expect(paydayNudge({ ...base, payday: 31 })?.standingDay).toBe(1);
});
