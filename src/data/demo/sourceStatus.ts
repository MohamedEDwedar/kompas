/* The prototype's C10 status frames: ?state=consent-soon / consent-expired (Today) and ?state=status (Sources). */
import type { SourceStatus } from '@/services/status/sourceStatus';

const abn = { id: 'bank:1', kind: 'bank' as const, name: 'ABN AMRO', lastUpdateAt: '2026-09-13T12:02:00.000Z', consentEnd: '2026-10-14', renew: { connectionId: 1, name: 'ABN AMRO', country: 'NL' }, route: '/settings/sources/banks/1' };
const soon: SourceStatus = { ...abn, problem: 'consent-soon', daysLeft: 9 };
const signedOut = { problem: 'login' as const, consentEnd: null, daysLeft: null, renew: null };

export const DEMO_TODAY_BANK: Partial<Record<string, SourceStatus>> = {
  'consent-soon': soon,
  'consent-expired': { ...abn, problem: 'expired', daysLeft: null },
};

export const DEMO_SOURCE_STATUSES: SourceStatus[] = [
  soon,
  { id: 'shop:lidl', kind: 'shop', name: 'Lidl Plus', lastUpdateAt: null, route: '/settings/sources/shops', ...signedOut },
  { id: 'mail:1', kind: 'mail', name: 'Gmail', lastUpdateAt: '2026-09-10T08:00:00.000Z', route: '/settings/sources/email', ...signedOut },
];
