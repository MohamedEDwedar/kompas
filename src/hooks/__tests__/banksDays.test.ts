import type { Connection } from '@/data/repos/bankConnections';
import { realBankDetail } from '../settings/bankDetail';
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
  ['ends today, date only', '2026-10-05', 'ends today', '1 account'],
  ['ends today, later', '2026-10-05T18:00:00Z', 'ends today', '1 account'],
  ['ends tomorrow', '2026-10-06', 'expires in 1 day', '1 account'],
  ['ends tomorrow in Amsterdam, still today in UTC', '2026-10-05T22:30:00Z', 'expires in 1 day', '1 account'],
  ['ends in seven days', '2026-10-12', 'expires in 7 days', '1 account'],
  ['ends in fourteen days, as Today warns', '2026-10-19T10:00:00Z', 'expires in 14 days', '1 account'],
  ['ends in fifteen days', '2026-10-20', 'connected', '1 account'],
  ['ended an hour ago', '2026-10-05T11:00:00Z', 'expired', '1 account'],
])('a consent that %s', (_, validUntil, label, sub) => {
  expect(row(validUntil)).toEqual([label, sub]);
});

test('a consent the bank refused reads expired whatever its date', () => {
  expect(row('2027-01-01', 'expired')[0]).toBe('expired');
});

// The bank's own page says the same as its row in the list, and "You sign in at ..., N days" counts the same days.
test.each([
  ['2026-10-05', 'ends today', 0, 'eindigt vandaag', 'ينتهي اليوم'],
  ['2026-10-05T22:30:00Z', 'expires in 1 day', 1, 'verloopt over 1 dag', 'ينتهي بعد يوم واحد'],
  ['2026-10-12', 'expires in 7 days', 7, 'verloopt over 7 dagen', 'ينتهي بعد ٧ أيام'],
  ['2026-10-05T11:00:00Z', 'expired', 0, 'verlopen', null],
  ['2027-03-12', 'connected', 158, 'verbonden', null],
])('the page of a bank whose consent ends %s: %s', (validUntil, en, days, nl, ar) => {
  const connection: Connection = { id: 1, aspspName: 'ABN AMRO', aspspCountry: 'NL', validUntil, status: 'active', lastSync: null, lastError: null, accounts: [] };
  const page = (lang: 'en' | 'nl' | 'ar') => realBankDetail({ connection, goals: [], callsToday: 0 }, now, lang);
  expect([page('en').status?.label, page('en').consentDays, page('nl').status?.label]).toEqual([en, days, nl]);
  if (ar) expect(page('ar').status?.label).toBe(ar);
  expect(row(validUntil)[0]).toBe(en);
});
