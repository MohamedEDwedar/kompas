import { realBanksModel } from '../settings/banks';
import type { SettingsSnapshot } from '../useSettingsData';

// Settings > Banks counts the days Today counts: Amsterdam calendar days, not periods of 24 hours.
const now = new Date('2026-10-05T12:00:00Z');
const row = (validUntil: string, status = 'active') => {
  const snap = { connections: [{ id: 1, bankKey: null, validUntil, accountCount: 1, aspspName: 'ABN AMRO', status, aspspCountry: 'NL', lastSync: null }], unlinkedAccounts: 0 } as unknown as SettingsSnapshot;
  const c = realBanksModel(snap, now, 'en').connections[0];
  return [c.status?.label, c.sub];
};

test.each([
  ['ends today, date only', '2026-10-05', undefined, 'ABN AMRO consent ends today'],
  ['ends today, later', '2026-10-05T18:00:00Z', undefined, 'ABN AMRO consent ends today'],
  // "1 days": there is no singular string for this chip (as before this change).
  ['ends tomorrow', '2026-10-06', 'expires in 1 days', '1 account'],
  ['ends tomorrow in Amsterdam, still today in UTC', '2026-10-05T22:30:00Z', 'expires in 1 days', '1 account'],
  ['ends in seven days', '2026-10-12', 'expires in 7 days', '1 account'],
  ['ends in eight days', '2026-10-13', 'connected', '1 account'],
  ['ended an hour ago', '2026-10-05T11:00:00Z', 'expired', '1 account'],
])('a consent that %s', (_, validUntil, label, sub) => {
  expect(row(validUntil)).toEqual([label, sub]);
});

test('a consent the bank refused reads expired whatever its date', () => {
  expect(row('2027-01-01', 'expired')[0]).toBe('expired');
});
