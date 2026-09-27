import type { Db } from '@/data/db';
import { clearNotificationIds, scheduledCandidates, setNotificationIds } from '@/data/repos/alerts';
import { log } from '@/lib/log';
import type { AlertKind } from '@/services/alerts/types';
import type { NotificationsAdapter } from '@/platform/notificationsTypes';
import { planNotifications } from './plan';
import { getNotificationSettings } from './settings';

// The real adapter loads expo-notifications, a native module: resolved on first use so tests and the web
// build can pass their own.
export const platformAdapter = (): NotificationsAdapter => (require('@/platform/notifications') as { notifications: NotificationsAdapter }).notifications;

/**
 * Phase 6a Task 8 (phone spec §12.3): cancel every Kompas notification, plan the open scheduled alerts again and
 * schedule them, storing each notification id on its alert row. Idempotent: rescheduling twice leaves one
 * notification per event. Without permission nothing is scheduled and the stored ids are cleared.
 */
export const NotificationScheduler = {
  async reschedule(db: Db, now: Date = new Date(), adapter: NotificationsAdapter = platformAdapter()): Promise<{ planned: number; scheduled: number }> {
    const settings = await getNotificationSettings(db);
    const cands = (await scheduledCandidates(db, now)).map((c) => ({ ...c, kind: c.kind as AlertKind }));
    const plan = planNotifications(cands, { now, settings });
    if (!(await adapter.ensurePermission())) {
      await clearNotificationIds(db);
      log.info('notifications: no permission', { planned: plan.length });
      return { planned: plan.length, scheduled: 0 };
    }
    await adapter.ensureChannels();
    await adapter.cancelAllKompas();
    await clearNotificationIds(db);
    const pairs: { id: number; notificationId: string | null }[] = [];
    for (const p of plan) pairs.push({ id: p.alertId, notificationId: await adapter.schedule(p) });
    await setNotificationIds(db, pairs);
    return { planned: plan.length, scheduled: pairs.length };
  },
};

let timer: ReturnType<typeof setTimeout> | null = null;
/** After a settings change or an edit that moves a date: one reschedule 300 ms after the last request. */
export function requestReschedule(db: () => Db): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    NotificationScheduler.reschedule(db()).catch((e) => log.warn('notifications.reschedule failed', String(e)));
  }, 300);
}
