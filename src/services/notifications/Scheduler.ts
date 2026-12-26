import type { Db } from '@/data/db';
import { clearNotificationIds, scheduledCandidates, setNotificationIds } from '@/data/repos/alerts';
import { log } from '@/lib/log';
import { t } from '@/i18n';
import { notifications } from '@/platform/registry';
import { CHANNELS } from '@/platform/notificationChannels';
import type { ChannelSpec, NotificationsAdapter } from '@/platform/notificationsTypes';
import { notificationCopy } from '@/services/alerts/copy';
import type { AlertKind } from '@/services/alerts/types';
import { useSession, type Lang } from '@/state/session';
import { planNotifications, type Planned } from './plan';
import { getNotificationSettings } from './settings';
import { debounceReschedule } from './rescheduleTimer';

// The platform registry loads the real adapter (expo-notifications, a native module) on first use; tests override it.
export const platformAdapter = (): NotificationsAdapter => notifications();

const CHANNEL_NAME_KEY = { 'kompas-info': 'kompas', 'kompas-warn': 'kompas-attention', 'kompas-critical': 'kompas-urgent' } as const;
/** The only place that names the channels: the adapter receives the strings. */
export const channelSpecs = (lang: Lang): ChannelSpec[] => CHANNELS.map((c) => ({ ...c, name: t(CHANNEL_NAME_KEY[c.id as keyof typeof CHANNEL_NAME_KEY], lang) }));

/** Builds each message's title and body in `lang`, then hands it to the adapter. */
export async function scheduleAll(adapter: NotificationsAdapter, plan: Planned[], lang: Lang): Promise<{ id: number; notificationId: string | null }[]> {
  const pairs: { id: number; notificationId: string | null }[] = [];
  for (const p of plan) {
    const { title, body } = notificationCopy(p.kind, p.payload, lang);
    pairs.push({ id: p.alertId, notificationId: await adapter.schedule({ alertId: p.alertId, kind: p.kind, fireAt: p.fireAt, channel: p.channel, route: p.route, title, body }) });
  }
  return pairs;
}

/**
 * Phase 6a Task 8 (phone spec §12.3): cancel every Kompas notification, plan the open scheduled alerts again and
 * schedule them, storing each notification id on its alert row. Idempotent: rescheduling twice leaves one
 * notification per event. Without permission nothing is scheduled and the stored ids are cleared.
 */
// K9: calls run one after another (a sync's step and a debounced requestReschedule must not interleave cancel and schedule).
let chain: Promise<unknown> = Promise.resolve();
export const NotificationScheduler = {
  /** `ask` false: without the permission nothing is planned, and Android's question is not put (C7, C-75: at the start of an app nothing has been said yet). */
  reschedule(db: Db, now: Date = new Date(), adapter: NotificationsAdapter = platformAdapter(), ask = true): Promise<{ planned: number; scheduled: number }> {
    const run = chain.then(() => rescheduleNow(db, now, adapter, ask));
    chain = run.catch(() => undefined);
    return run;
  },
};

async function rescheduleNow(db: Db, now: Date, adapter: NotificationsAdapter, ask: boolean): Promise<{ planned: number; scheduled: number }> {
  const settings = await getNotificationSettings(db);
  const cands = (await scheduledCandidates(db, now)).map((c) => ({ ...c, kind: c.kind as AlertKind }));
  const plan = planNotifications(cands, { now, settings });
  if (!(ask ? await adapter.ensurePermission() : (await adapter.permissionState()) === 'granted')) {
    await clearNotificationIds(db);
    log.info('notifications: no permission', { planned: plan.length });
    return { planned: plan.length, scheduled: 0 };
  }
  const lang = useSession.getState().lang;
  await adapter.ensureChannels(channelSpecs(lang));
  await adapter.cancelAllKompas();
  await clearNotificationIds(db);
  const pairs = await scheduleAll(adapter, plan, lang);
  await setNotificationIds(db, pairs);
  return { planned: plan.length, scheduled: pairs.length };
}

/** After a settings change or an edit that moves a date: one reschedule 300 ms after the last request. */
export function requestReschedule(db: () => Db): void {
  debounceReschedule(() => {
    NotificationScheduler.reschedule(db()).catch((e) => log.warn('notifications.reschedule failed', String(e)));
  }, 300);
}
