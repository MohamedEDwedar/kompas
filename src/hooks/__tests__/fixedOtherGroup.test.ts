import { buildFixed, type CommitmentDetail } from '../useFixed';

const NOW = new Date('2026-09-13T12:00:00+02:00');
const row = (id: number, label: string, categoryKey: string, categoryLabel: string): CommitmentDetail => ({
  id, label, amountCents: 5000, cadence: 'monthly', dueDay: 5, categoryKey, categoryLabel, confirmed: true, detectedSeen: null, lastSeenIso: null, showInFixed: true,
  provider: null, type: null, startDate: null, endDate: null, noticeDays: null, notes: null, amountUnknown: false,
});
const build = (commitments: CommitmentDetail[]) => buildFixed({ now: NOW, lang: 'en', demo: true, payday: 24, commitments, due: { dueCents: 0, paidCents: 0, next: null } });

// Owner bug: a fixed cost in any other category (a lease, a union fee) was on no list.
test('a fixed cost outside Housing, Insurance and Subscriptions is listed in "Other fixed costs", after those three', () => {
  const m = build([row(1, 'Car lease', 'vervoer', 'Transport'), row(2, 'Netflix', 'abonnementen', 'Subscriptions'), row(3, 'Rent', 'wonen', 'Housing'), row(4, 'Union fee', 'overig', 'Other')]);
  expect(m.groups.map((g) => [g.title, g.rows.map((r) => r.label)])).toEqual([['Housing', ['Rent']], ['Subscriptions', ['Netflix']], ['Other fixed costs', ['Car lease', 'Union fee']]]);
});

test('no other fixed costs, no group; a row hidden from the list stays hidden', () => {
  expect(build([row(3, 'Rent', 'wonen', 'Housing')]).groups).toHaveLength(1);
  expect(build([{ ...row(1, 'Car lease', 'vervoer', 'Transport'), showInFixed: false }]).groups).toHaveLength(0);
});
