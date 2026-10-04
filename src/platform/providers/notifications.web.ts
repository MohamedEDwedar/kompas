import type { NotificationsAdapter } from '../notificationsTypes';

export type { NotificationsAdapter, NotificationTap } from '../notificationsTypes';

// The web build is the demo: no local notifications there.
export const notifications: NotificationsAdapter = {
  ensurePermission: async () => false,
  permissionState: async () => 'denied',
  ensureChannels: async () => {},
  cancelAllKompas: async () => {},
  schedule: async () => 'web',
  list: async () => [],
  onTap: () => () => {},
};
