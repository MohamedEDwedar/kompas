import { byNextNotice, certainOf, contractAlertDates, contractStatus, estimateOf, healthInsuranceEnd, isFixedType, noticeDeadline, suggestContract, switchWindow } from '../fixedContract';

const at = (iso: string) => new Date(`${iso}T12:00:00`);

test('the notice deadline and the two reminders', () => {
  expect(noticeDeadline('2027-03-01', 30)).toBe('2027-01-30');
  expect(contractAlertDates('2027-03-01', 30)).toEqual(['2027-01-16', '2027-01-30']);
});

test('health insurance runs to 31 December and has a switch window; other types have none', () => {
  expect(healthInsuranceEnd(at('2026-09-27'))).toBe('2026-12-31');
  expect(switchWindow('health_insurance', at('2026-09-27'))).toEqual({ from: '2026-11-12', to: '2026-12-31' });
  expect(switchWindow('energy', at('2026-09-27'))).toBeNull();
  expect(switchWindow(null, at('2026-09-27'))).toBeNull();
});

test('status: no end date is monthly; expiring from 60 days before the deadline; ended after the end date; a null notice counts 30 days', () => {
  const now = at('2026-09-27');
  expect(contractStatus({ endDate: null, noticeDays: null }, now)).toBe('monthly');
  expect(contractStatus({ endDate: '2027-12-01', noticeDays: 30 }, now)).toBe('ok');
  expect(contractStatus({ endDate: '2026-11-15', noticeDays: 30 }, now)).toBe('expiring');
  expect(contractStatus({ endDate: '2026-10-10', noticeDays: 30 }, now)).toBe('deadline_passed');
  expect(contractStatus({ endDate: '2026-09-01', noticeDays: 30 }, now)).toBe('ended');
  expect(contractStatus({ endDate: '2026-11-15', noticeDays: null }, now)).toBe(contractStatus({ endDate: '2026-11-15', noticeDays: 30 }, now));
});

test('type and provider are suggested from the merchant, never an end date', () => {
  expect(suggestContract({ label: 'Vattenfall', categoryKey: 'wonen' })).toEqual({ type: 'energy', provider: 'Vattenfall' });
  expect(suggestContract({ label: 'KPN Mobiel', categoryKey: 'abonnementen' })).toEqual({ type: 'phone', provider: 'KPN' });
  expect(suggestContract({ label: 'Zilveren Kruis', categoryKey: 'verzekeringen' })).toEqual({ type: 'health_insurance', provider: 'Zilveren Kruis' });
  expect(suggestContract({ label: 'Ziggo', categoryKey: 'abonnementen' })).toEqual({ type: 'internet', provider: 'Ziggo' });
  expect(suggestContract({ label: 'Huur september', categoryKey: 'wonen' })).toEqual({ type: 'rent', provider: null });
  // Jev's answer at its act band wins over the name; below it the name and the category speak.
  expect(suggestContract({ label: 'Unknown Co', categoryKey: 'overig', guess: 'internet', guessIsSure: true })).toEqual({ type: 'internet', provider: null });
  expect(suggestContract({ label: 'Unknown Co', categoryKey: 'overig', guess: 'internet', guessIsSure: false })).toEqual({ type: null, provider: null });
  expect(suggestContract({ label: 'Univé', categoryKey: 'verzekeringen' })).toEqual({ type: 'insurance', provider: 'Univé' });
  expect(suggestContract({ label: 'Netflix', categoryKey: 'abonnementen' })).toEqual({ type: 'subscription', provider: null });
  expect(suggestContract({ label: 'Gemeente', categoryKey: 'wonen' })).toEqual({ type: null, provider: null });
});

test('fixed types are a closed list', () => {
  expect(isFixedType('energy')).toBe(true);
  expect(isFixedType('energie')).toBe(false); // the old Dutch kind: only the migration maps it
});

test('the "with an end date" order: nearest notice deadline first, ended last', () => {
  const rows = [
    { id: 1, endDate: '2027-06-01', noticeDays: 30 }, { id: 2, endDate: '2026-12-01', noticeDays: 30 },
    { id: 3, endDate: '2026-08-01', noticeDays: 30 }, { id: 4, endDate: '2026-12-01', noticeDays: 90 },
  ];
  expect(byNextNotice(rows, '2026-09-27').map((r) => r.id)).toEqual([4, 2, 1, 3]);
});

test('certain: the owner\'s own row, a contract, an edited row; likely: read from history or converted', () => {
  expect(certainOf(null, {})).toBe(true);
  expect(certainOf('{"manual":true}', {})).toBe(true);
  expect(certainOf('{"edited":true,"seen":3}', {})).toBe(true);
  expect(certainOf('{"seen":6,"lastSeen":"2026-09-01"}', {})).toBe(false);
  expect(certainOf('{"origin":"provision"}', {})).toBe(false);
  expect(certainOf('{"seen":6}', { endDate: '2027-01-01' })).toBe(true);
  expect(certainOf('{"seen":6}', { startDate: '2026-01-01' })).toBe(true);
});

test('an estimate is a converted potje or a seeded calendar cost until the bank shows it, edited or not; not a monthly one, nor one the owner sets nothing aside for', () => {
  const of = (merchantKey: string | null, detectedJson: string | null, o: { cadence?: 'monthly' | 'quarterly'; reserveCents?: number } = {}) => estimateOf({ merchantKey, detectedJson, cadence: 'yearly', reserveCents: null, ...o });
  const EDITED = '{"edited":true}';
  expect(of('provision:5', null)).toBe(true);
  expect(of('provision:5', 'not json')).toBe(true);
  expect(of('calendar:vakantie', '{"origin":"calendar"}')).toBe(true);
  expect(of('calendar:vakantie', EDITED)).toBe(true);
  expect(of('calendar:vakantie', EDITED, { cadence: 'quarterly', reserveCents: 500 })).toBe(true);
  expect(of('calendar:vakantie', EDITED, { cadence: 'monthly' })).toBe(false);
  expect(of('calendar:vakantie', EDITED, { reserveCents: 0 })).toBe(false);
  expect(of('provision:5', '{"origin":"provision"}', { reserveCents: 0 })).toBe(true); // it had no set-aside on main either, and was no bill
  expect(of('name:NETFLIX', null)).toBe(false);
  expect(of(null, null)).toBe(false);
});
