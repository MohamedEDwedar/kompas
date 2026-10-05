import { buildFixedDetail } from '../useFixedDetail';
import type { CommitmentDetail } from '../useFixed';

const NOW = new Date('2026-09-27T12:00:00+02:00');
const row = (o: Partial<CommitmentDetail> = {}): CommitmentDetail => ({
  id: 1, label: 'Energie · Eneco', amountCents: 14500, cadence: 'monthly', dueDay: 1, categoryKey: 'energie', categoryLabel: 'Energie', confirmed: true, detectedSeen: null, lastSeenIso: null,
  showInFixed: true, provider: null, type: null, startDate: null, endDate: null, noticeDays: null, notes: null, amountUnknown: false, ...o,
});
const detail = (o: Partial<CommitmentDetail>) => buildFixedDetail({ now: NOW, lang: 'en', demo: false, series: [], paidThisCycle: null, commitments: [row(o)] }, 1)!;

test('a fixed cost with contract facts shows them, with the notice deadline', () => {
  const d = detail({ type: 'energy', provider: 'Eneco', startDate: '2025-03-01', endDate: '2027-03-01', noticeDays: 30, notes: 'Fixed rate' });
  expect(d.contract).toEqual({ type: 'energy', typeLabel: 'Energy', provider: 'Eneco', startDate: '2025-03-01', endDate: '2027-03-01', noticeBy: '2027-01-30', noticeDays: 30, notes: 'Fixed rate', status: 'ok' });
});

test('a fixed cost with none of the facts has no contract section content', () => {
  expect(detail({}).contract).toBeNull();
});

test('health insurance without an end date shows the 31 December suggestion, with a 30-day default notice', () => {
  expect(detail({ type: 'health_insurance' }).contract).toMatchObject({ endDate: '2026-12-31', noticeBy: '2026-12-01', status: 'ok' });
});

test('the sheet gets the facts to edit', () => {
  expect(detail({ type: 'phone', provider: 'KPN', endDate: '2027-01-15', noticeDays: 30 }).candidate).toMatchObject({ type: 'phone', provider: 'KPN', endDate: '2027-01-15', noticeDays: 30, startDate: null, notes: null });
});
