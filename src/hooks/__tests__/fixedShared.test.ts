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

test('the detail shows the Household section on a phone with a household, with the sheet\'s cost; a member\'s synthetic cost has none to split', () => {
  const base = { now: NOW, lang: 'en' as const, demo: false, series: [], paidThisCycle: null };
  expect(buildFixedDetail({ ...base, commitments: [rent] }, 1)!.household).toBeNull();
  expect(buildFixedDetail({ ...base, commitments: [{ ...rent, householdOn: true }] }, 1)!.household).toEqual({ shared: null, cost: expect.objectContaining({ attachedId: 1, amountCents: 115000, cadence: 'monthly', dueDay: 24, categoryKey: 'wonen' }) });
  const shared = buildFixedDetail({ ...base, commitments: [{ ...rent, share }] }, 1)!.household!;
  expect(shared.shared).toEqual({ shareId: 's', yourShareCents: 57500, ratio: '50 / 50', others: [{ name: 'Sara', hue: 'vers' }] });
  expect(shared.cost!.current).toEqual({ mode: 'equal', percents: undefined, since: '2026-08-01' });
  expect(buildFixedDetail({ ...base, commitments: [{ ...rent, id: -1, share }] }, -1)!.household!.cost).toBeNull();
});

test('in the demo the section shows only in its own frames', () => {
  const base = { now: NOW, lang: 'en' as const, demo: true, series: [], paidThisCycle: null, commitments: [{ ...rent, householdOn: true as const }] };
  expect(buildFixedDetail(base, 1)!.household).toBeNull();
  expect(buildFixedDetail({ ...base, state: 'household' }, 1)!.household).not.toBeNull();
});
