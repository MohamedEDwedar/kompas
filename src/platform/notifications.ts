import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { t } from '@/i18n';
import { alertCopy } from '@/services/alerts/copy';
import { useSession } from '@/state/session';
import type { NotificationsAdapter, NotificationTap } from './notificationsTypes';

export type { NotificationsAdapter, NotificationTap } from './notificationsTypes';

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

const tapOf = (r: Notifications.NotificationResponse | null): NotificationTap | null => {
  const data = r?.notification.request.content.data as { app?: string; route?: unknown; alertId?: unknown } | undefined;
  if (data?.app !== 'kompas') return null;
  return { route: typeof data.route === 'string' ? data.route : null, alertId: typeof data.alertId === 'number' ? data.alertId : null };
};

export const notifications: NotificationsAdapter = {
  async ensurePermission() {
    const current = await Notifications.getPermissionsAsync();
    if (current.granted) return true;
    if (!current.canAskAgain) return false;
    return (await Notifications.requestPermissionsAsync()).granted;
  },
  async permissionState() {
    const p = await Notifications.getPermissionsAsync();
    return p.granted ? 'granted' : p.canAskAgain ? 'undetermined' : 'denied';
  },
  async ensureChannels() {
    if (Platform.OS !== 'android') return;
    const lang = useSession.getState().lang;
    await Notifications.setNotificationChannelAsync('kompas-info', { name: t('kompas', lang), importance: Notifications.AndroidImportance.DEFAULT });
    await Notifications.setNotificationChannelAsync('kompas-warn', { name: t('kompas-aandacht', lang), importance: Notifications.AndroidImportance.HIGH });
    await Notifications.setNotificationChannelAsync('kompas-critical', { name: t('kompas-dringend', lang), importance: Notifications.AndroidImportance.MAX, bypassDnd: true });
  },
  async cancelAllKompas() {
    const all = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(all.filter((n) => (n.content.data as { app?: string } | undefined)?.app === 'kompas').map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)));
  },
  async schedule(p) {
    const { title, body } = alertCopy(p.kind, p.payload, useSession.getState().lang);
    return Notifications.scheduleNotificationAsync({
      content: { title, body, data: { app: 'kompas', alertId: p.alertId, route: p.route, kind: p.kind } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: p.fireAt, channelId: p.channel },
    });
  },
  async list() {
    const all = await Notifications.getAllScheduledNotificationsAsync();
    return all
      .filter((n) => (n.content.data as { app?: string } | undefined)?.app === 'kompas')
      .map((n) => {
        const trigger = n.trigger as { value?: number; date?: number | string } | null;
        const at = trigger?.value ?? trigger?.date;
        return { id: n.identifier, fireAt: at != null ? new Date(at) : null, kind: String((n.content.data as { kind?: string }).kind ?? '') };
      });
  },
  onTap(handler) {
    void Notifications.getLastNotificationResponseAsync().then((r) => {
      const tap = tapOf(r);
      if (tap) {
        handler(tap);
        void Notifications.clearLastNotificationResponseAsync();
      }
    });
    const sub = Notifications.addNotificationResponseReceivedListener((r) => {
      const tap = tapOf(r);
      if (tap) handler(tap);
    });
    return () => sub.remove();
  },
};
