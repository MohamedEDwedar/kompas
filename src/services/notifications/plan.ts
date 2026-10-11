import type { AlertKind, AlertPayload, Severity } from '@/services/alerts/types';
import { groupOf, type NotificationSettings } from './settings';

// Phase 6a Task 6 (phone spec §12.3, §28.1 rule 2): which scheduled alerts become local notifications, when, and
// on which Android channel. Pure: the scheduler (Scheduler.ts) is the side effect.
export interface Candidate { id: number; kind: AlertKind; severity: Severity; scheduleAt: string; route: string | null; payload: AlertPayload }
export interface Planned { alertId: number; kind: AlertKind; severity: Severity; fireAt: Date; channel: 'kompas-info' | 'kompas-warn' | 'kompas-critical'; route: string | null; payload: AlertPayload }

export const CAP = 56; // Android keeps at most 64 alarms per app; iOS 64 pending — leave headroom (§28.1 rule 2)
export const PRIORITY: AlertKind[] = ['commitment_risk', 'liability_due', 'bank_session_expiring', 'income_missing', 'commitment_due', 'payday_save', 'wish_decide', 'agenda_alert', 'weekly_review', 'daily_allowance', 'contract_expiring', 'stale_data'];
const ROLLING: AlertKind[] = ['daily_allowance', 'stale_data']; // rebuilt every sync, so only the next 7 days
const WEEK_MS = 7 * 86_400_000;

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/** 22:00–07:00 wraps midnight; 13:00–14:00 does not. */
export function inQuietHours(d: Date, quiet: { from: string; to: string }): boolean {
  const m = d.getHours() * 60 + d.getMinutes();
  const from = minutes(quiet.from);
  const to = minutes(quiet.to);
  return from < to ? m >= from && m < to : m >= from || m < to;
}

/** The next quiet-hours end after `d`. */
export function shiftOutOfQuiet(d: Date, quiet: { from: string; to: string }): Date {
  const end = minutes(quiet.to);
  const r = new Date(d);
  r.setHours(Math.floor(end / 60), end % 60, 0, 0);
  if (r <= d) r.setDate(r.getDate() + 1);
  return r;
}

const CHANNEL: Record<Severity, Planned['channel']> = { info: 'kompas-info', warn: 'kompas-warn', critical: 'kompas-critical' };
const rank = (k: AlertKind) => {
  const i = PRIORITY.indexOf(k);
  return i < 0 ? PRIORITY.length : i;
};

export function planNotifications(cands: Candidate[], o: { now: Date; settings: NotificationSettings }): Planned[] {
  const { now, settings } = o;
  const muted = settings.mutedUntil ? Date.parse(settings.mutedUntil) : 0;
  const seen = new Set<number>();
  const out: Planned[] = [];
  for (const c of cands) {
    if (seen.has(c.id)) continue;
    // ponytail: scheduleAt is device-local wall clock; a DST switch moves a 07:30 nudge by an hour twice a year.
    let fireAt = new Date(c.scheduleAt);
    if (Number.isNaN(fireAt.getTime()) || fireAt <= now) continue;
    const group = groupOf(c.kind);
    if (group && !settings.groups[group]) continue;
    const critical = c.severity === 'critical';
    if (!critical && muted > fireAt.getTime()) continue;
    if (ROLLING.includes(c.kind) && fireAt.getTime() - now.getTime() > WEEK_MS) continue;
    // An agenda alert is a time the owner chose himself: quiet hours do not move it.
    if (!critical && c.kind !== 'agenda_alert' && inQuietHours(fireAt, settings.quiet)) fireAt = shiftOutOfQuiet(fireAt, settings.quiet);
    seen.add(c.id);
    out.push({ alertId: c.id, kind: c.kind, severity: c.severity, fireAt, channel: CHANNEL[c.severity], route: c.route, payload: c.payload });
  }
  out.sort((a, b) => Number(b.severity === 'critical') - Number(a.severity === 'critical') || rank(a.kind) - rank(b.kind) || a.fireAt.getTime() - b.fireAt.getTime());
  return out.slice(0, CAP);
}
