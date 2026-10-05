import { buildFixed, type CommitmentDetail } from '../useFixed';

const NOW = new Date('2026-09-27T12:00:00+02:00');
const row = (o: Partial<CommitmentDetail>): CommitmentDetail => ({
  id: 1, label: 'Energie · Eneco', amountCents: 14500, cadence: 'monthly', dueDay: 1, categoryKey: 'energie', categoryLabel: 'Energie', confirmed: true, detectedSeen: null, lastSeenIso: null,
  showInFixed: true, provider: 'Eneco', type: 'energy', startDate: null, endDate: '2027-03-01', noticeDays: 30, notes: null, amountUnknown: false, ...o,
});
const due = { dueCents: 0, paidCents: 0, next: null };
const input = (ending: CommitmentDetail[]) => ({ now: NOW, lang: 'en' as const, demo: false, payday: 24, commitments: [], due, ending });

test('the end-date list shows each fixed cost with its notice deadline, switch window or unknown amount, in the order it is given', () => {
  const m = buildFixed(input([
    row({ id: 2, label: 'Zorgverzekering', amountCents: 14200, type: 'health_insurance', endDate: '2026-12-31', endSuggested: true, noticeDays: null }),
    row({ id: 3, label: 'Mobiel · Odido', amountCents: 0, amountUnknown: true, type: 'phone', endDate: '2027-01-15' }),
    row({ id: 1 }),
  ]));
  expect(m.ending.map((r) => [r.id, r.cadenceLabel])).toEqual([
    [2, '€142 per month · switch 12 Nov – 31 Dec'], [3, 'amount unknown · Edit'], [1, '€145 per month · Notice by 30 Jan'],
  ]);
  expect(m.ending.map((r) => r.amountUnknown)).toEqual([false, true, false]);
});

test('a notice deadline within 60 days carries the "ends" chip in the tight tone; an ended fixed cost says so', () => {
  const m = buildFixed(input([row({ id: 1, endDate: '2026-11-15' }), row({ id: 2, endDate: '2026-09-01' }), row({ id: 3, endDate: '2027-12-01' })]));
  expect(m.ending[0].status).toEqual({ text: 'ends 15 Nov', tone: 'tight' });
  expect(m.ending[1].cadenceLabel).toBe('€145 per month · ended 1 Sep');
  expect(m.ending[2].status).toEqual({ text: '', tone: 'ink-2' });
});

test('a fixed cost with an unknown amount is also marked in the full list', () => {
  const m = buildFixed({ now: NOW, lang: 'en', demo: false, payday: 24, commitments: [row({ id: 3, label: 'Odido', amountCents: 0, amountUnknown: true, categoryKey: 'abonnementen', categoryLabel: 'Abonnementen' })], due, paidDays: {}, dueDays: { 3: null } });
  expect(m.groups[0].rows[0]).toMatchObject({ amountUnknown: true, status: { text: 'amount unknown · Edit' } });
});
