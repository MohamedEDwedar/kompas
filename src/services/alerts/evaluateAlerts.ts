import { eq } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { alerts } from '@/data/schema';
import { listConnections } from '@/data/repos/bankConnections';
import { getSetting } from '@/data/repos/settings';
import { dayKey } from '@/services/sync/throttle';
import { daysBetween } from '@/lib/dateMath';
import { amsterdamDay } from '@/lib/dates';

// Phase 5's two rules (phone spec §12.2). Phase 6 replaces the registry with its rule engine and keeps
// evaluateAlerts' signature; until then these alerts show in the Inbox only (no notification).
type Rule = (db: Db, now: Date) => Promise<{ kind: string; dedupeKey: string; severity: 'info' | 'warn' | 'critical'; payload: unknown }[]>;

const DAY = 86_400_000;

/** A bank consent running out: at 14 days, at 3 days and when expired — one alert per connection per step. */
export const bankSessionExpiring: Rule = async (db, now) =>
  (await listConnections(db, now)).flatMap((c) => {
    // Calendar days, as the screens count them ("verloopt over 3 dagen").
    const left = daysBetween(amsterdamDay(now), c.validUntil.slice(0, 10));
    const bucket = c.status === 'expired' || left < 0 ? 'expired' : left <= 3 ? '3d' : left <= 14 ? '14d' : null;
    if (!bucket || c.status === 'error') return [];
    return [{ kind: 'bank_session_expiring', dedupeKey: `bank_session_expiring:${c.id}:${bucket}`, severity: bucket === '14d' ? 'warn' as const : 'critical' as const, payload: { connectionId: c.id, aspspName: c.aspspName, validUntil: c.validUntil } }];
  });

/** No successful sync for more than 3 days: a nudge once a day. A phone that never synced is not "stale". */
export const staleData: Rule = async (db, now) => {
  const last = await getSetting<string>(db, 'lastSyncAt');
  if (!last || now.getTime() - Date.parse(last) <= 3 * DAY) return [];
  return [{ kind: 'stale_data', dedupeKey: `stale_data:${dayKey(now)}`, severity: 'info', payload: { lastSyncAt: last } }];
};

const RULES: Rule[] = [bankSessionExpiring, staleData];

/** Runs the rules and stores each new alert once (by dedupe key); returns how many were new. */
export async function evaluateAlerts(db: Db, now: Date): Promise<number> {
  let added = 0;
  for (const rule of RULES) {
    for (const a of await rule(db, now)) {
      const [have] = await db.select({ id: alerts.id }).from(alerts).where(eq(alerts.dedupeKey, a.dedupeKey)).limit(1);
      if (have) continue;
      await db.insert(alerts).values({ kind: a.kind, dedupeKey: a.dedupeKey, payloadJson: JSON.stringify(a.payload), severity: a.severity, createdAt: now.toISOString() });
      added++;
    }
  }
  return added;
}
