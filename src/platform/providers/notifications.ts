import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import type { NotificationsAdapter, NotificationTap } from '../notificationsTypes';

export type { NotificationsAdapter, NotificationTap } from '../notificationsTypes';

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

const tapOf = (r: Notifications.NotificationResponse | null): NotificationTap | null => {
  const data = r?.notification.request.content.data as { app?: string; route?: unknown; alertId?: unknown } | undefined;
  if (data?.app !== 'kompas') return null;
  return { route: typeof data.route === 'string' ? data.route : null, alertId: typeof data.alertId === 'number' ? data.alertId : null };
};

const channelId = (id: string) => `${id}-v2`;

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
  async ensureChannels(specs) {
    if (Platform.OS !== 'android') return;
    const level = { default: Notifications.AndroidImportance.DEFAULT, high: Notifications.AndroidImportance.HIGH, max: Notifications.AndroidImportance.MAX };
    // Android keeps a channel's settings once it exists, so the lock-screen setting (review S17) needs new ids; the old ones go.
    for (const c of specs) await Notifications.deleteNotificationChannelAsync(c.id);
    for (const c of specs) await Notifications.setNotificationChannelAsync(channelId(c.id), { name: c.name, importance: level[c.importance], lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE, ...(c.bypassDnd ? { bypassDnd: true } : {}) });
  },
  async cancelAllKompas() {
    const all = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(all.filter((n) => (n.content.data as { app?: string } | undefined)?.app === 'kompas').map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)));
  },
  async schedule(m) {
    return Notifications.scheduleNotificationAsync({
      content: { title: m.title, body: m.body, data: { app: 'kompas', alertId: m.alertId, route: m.route, kind: m.kind } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: m.fireAt, channelId: channelId(m.channel) },
    });
  },
  async list() {
    const all = await Notifications.getAllScheduledNotificationsAsync();
    return all
      .filter((n) => (n.content.data as { app?: string } | undefined)?.app === 'kompas')
      .map((n) => {
        const trigger = n.trigger as { value?: number; date?: number | string } | null;
        const at = trigger?.value ?? trigger?.date;
        return { id: n.identifier, fireAt: at != null ? new Date(at) : null, kind: String((n.content.data as { kind?: string }).kind ?? ''), title: n.content.title ?? undefined };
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
