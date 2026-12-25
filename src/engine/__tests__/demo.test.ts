import { fixture } from '@/data/demo/fixture';
import { cycleFor } from '../cycle';
import { reserveOf, safeToSpend, type CommitmentRow } from '../budget';

test('the demo fixture reproduces the hero € 412,30', () => {
  const cycle = cycleFor(24, new Date('2026-09-13T12:00:00+02:00'));
  const inWindow = (d: string) => d >= cycle.start && d <= cycle.end;

  const income = fixture.transactions!
    .filter((t) => t.incomeSourceId && inWindow(t.bookingDate))
    .reduce((a, t) => a + t.amountCents, 0);

  // The yearly costs are not in the fixed sum: each period sets their reserve aside (Clarity C6).
  const active = fixture.commitments!.filter((c) => c.active === 1 || (c.active as unknown) === true);
  const fixedDue = active.filter((c) => c.cadence !== 'yearly').reduce((a, c) => a + c.amountCents, 0);
  const setAside = active.reduce((a, c) => a + reserveOf(c as unknown as CommitmentRow), 0);

  const savings = fixture.goals!
    .filter((g) => g.isBuffer && (g.active === 1 || (g.active as unknown) === true))
    .reduce((a, g) => a + g.monthlyContributionCents, 0);

  const variable = -fixture.transactions!
    .filter((t) => t.amountCents < 0 && t.categoryId && t.categoryId >= 1 && t.categoryId <= 7 && inWindow(t.bookingDate))
    .reduce((a, t) => a + t.amountCents, 0);

  const r = safeToSpend({ incomeCents: income, fixedDueCents: fixedDue, provisionsCents: setAside, savingsCents: savings, variableSpentCents: variable, cycle });

  expect(r.safeCents).toBe(41230);
  expect(r.perDayCents).toBe(3748);
  expect(r.perDayEuros).toBe(37);
  expect(cycle.left).toBe(11);
});
