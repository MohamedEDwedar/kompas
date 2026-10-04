import { amsterdamDay } from '@/lib/dateMath';
// Bank-call throttling (build plan Phase 5, PSD2's unattended-access limit): at most one sync of an account
// every 3 h unless the owner forces it, and never more than 4 accesses of an account a day. Pure.
export interface CallLog { [date: string]: number } // settings `bank.calls.<connectionId>.<accountId>`

export const dayKey = amsterdamDay; // the app's day: the 4-a-day cap resets at Amsterdam midnight
export const callsToday = (log: CallLog, now: Date) => log[dayKey(now)] ?? 0;

export function shouldCall(i: { lastSuccess: string | null; force: boolean; now: Date; log: CallLog; minGapHours?: number; dailyCap?: number }): { ok: true } | { ok: false; reason: 'throttled' | 'cap' } {
  if (callsToday(i.log, i.now) >= (i.dailyCap ?? 4)) return { ok: false, reason: 'cap' };
  if (!i.force && i.lastSuccess && i.now.getTime() - Date.parse(i.lastSuccess) < (i.minGapHours ?? 3) * 3_600_000) return { ok: false, reason: 'throttled' };
  return { ok: true };
}

/** Today's count plus one; entries older than a week are dropped so the settings row stays small. */
export function recordCall(log: CallLog, now: Date): CallLog {
  const weekAgo = dayKey(new Date(now.getTime() - 7 * 86_400_000));
  const kept = Object.fromEntries(Object.entries(log).filter(([d]) => d > weekAgo));
  return { ...kept, [dayKey(now)]: (kept[dayKey(now)] ?? 0) + 1 };
}
