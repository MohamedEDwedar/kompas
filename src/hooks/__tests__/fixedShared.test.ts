import { buildFixed, type CommitmentDetail } from '../useFixed';
import { buildFixedDetail } from '../useFixedDetail';

const NOW = new Date('2026-09-13T14:10:00+02:00');
const rent: CommitmentDetail = { id: 1, label: 'Huur', amountCents: 115000, cadence: 'monthly', dueDay: 24, categoryKey: 'wonen', categoryLabel: 'Wonen', confirmed: true, detectedSeen: null, lastSeenIso: null, showInFixed: true, provider: 'Housing association', type: null, startDate: null, endDate: null, noticeDays: null, notes: null, amountUnknown: false };
const share = { shareId: 's', yourShareCents: 57500, fullCents: 115000, fellBack: false, payerId: 'me', mode: 'equal' as const, since: '2026-08-01', others: [{ id: 'sa', name: 'Sara', color: 'vers' }], ratio: '50 / 50' };
const due = { dueCents: 57500, paidCents: 68000, next: null };

test('a shared row keeps the whole bill and carries your share and who it is shared with; the summary is composed, not the demo literal', () => {
  const m = buildFixed({ now: NOW, lang: 'en', demo: true, payday: 24, commitments: [{ ...rent, share }], due });
  expect(m.groups[0].rows[0]).toMatchObject({ amountCents: 115000, share: { cents: 57500, name: 'Sara', hue: 'vers' } });
  expect(m.summary).toBe('€1,255 per month · paid €680 this period, €575 to go');
  expect(buildFixed({ now: NOW, lang: 'en', demo: true, payday: 24, commitments: [rent], due }).groups[0].rows[0].share).toBeUndefined();
});

test('a cost that another member pays is known as theirs, with your part of it; one of your own has the Shared switch instead', () => {
  const base = { now: NOW, lang: 'en' as const, demo: false, series: [], paidThisCycle: null };
  expect(buildFixedDetail({ ...base, commitments: [{ ...rent, share }] }, 1)!.theirs).toBeUndefined();
  const theirs = buildFixedDetail({ ...base, commitments: [{ ...rent, id: -1, share: { ...share, payerId: 'sa' } }] }, -1)!.theirs;
  expect(theirs).toEqual({ payer: 'Sara', yourShareCents: 57500, ratio: '50 / 50', others: [{ name: 'Sara', hue: 'vers' }] });
  expect(buildFixedDetail({ ...base, commitments: [{ ...rent, id: -1, share: { ...share, payerId: 'gone' } }] }, -1)!.theirs!.payer).toBeNull();
});

test('in the demo it is a frame of its own', () => {
  const base = { now: NOW, lang: 'en' as const, demo: true, series: [], paidThisCycle: null, commitments: [rent] };
  expect(buildFixedDetail(base, 1)!.theirs).toBeUndefined();
  expect(buildFixedDetail({ ...base, state: 'theirs' }, 1)!.theirs).toMatchObject({ payer: 'Sara', yourShareCents: 57500 });
});
