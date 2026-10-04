import { addDays, amsterdamYearMonth, daysBetween } from '@/lib/dateMath';

// Phase 6a Task 10 (F24, phone spec §15.10): a contract's notice deadline and its reminder dates. Pure.
export type ContractKind = 'energie' | 'zorg' | 'telefoon' | 'internet' | 'verzekering' | 'anders'; // not a category key

const localIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The last day notice can be given: the end date minus the notice period. */
export const noticeDeadline = (endDate: string, noticeDays: number): string => addDays(endDate, -noticeDays);

/** The two reminders: 14 days before the notice deadline, and on it. */
export const contractAlertDates = (endDate: string, noticeDays: number): [string, string] => {
  const deadline = noticeDeadline(endDate, noticeDays);
  return [addDays(deadline, -14), deadline];
};

/** Dutch health insurance always runs to 31 December (§15.10). */
export const healthInsuranceEnd = (now: Date): string => `${amsterdamYearMonth(now)[0]}-12-31`;

/** Health insurance can be switched from 12 November to 31 December; other kinds have no window. */
export function switchWindow(kind: ContractKind | string, now: Date): { from: string; to: string } | null {
  return kind === 'zorg' ? { from: `${amsterdamYearMonth(now)[0]}-11-12`, to: healthInsuranceEnd(now) } : null;
}

/** monthly: no end date; expiring: from 60 days before the notice deadline; deadline_passed after it; ended once the end date itself is behind us. */
export function contractStatus(c: { endDate: string | null; noticeDays: number }, now: Date): 'monthly' | 'ok' | 'expiring' | 'deadline_passed' | 'ended' {
  if (!c.endDate) return 'monthly';
  if (c.endDate < localIso(now)) return 'ended'; // the end date itself is behind us
  if (c.endDate < localIso(now)) return 'ended';
  const left = daysBetween(localIso(now), noticeDeadline(c.endDate, c.noticeDays));
  return left < 0 ? 'deadline_passed' : left <= 60 ? 'expiring' : 'ok';
}
