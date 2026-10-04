import type { ChannelSpec, NotificationsAdapter, PlannedMessage } from '@/platform/notificationsTypes';

/** Records what the scheduler hands the OS: `scheduled` is the full history, `store` what is live now. */
export function createMemoryNotifications(granted = true) {
  const store = new Map<string, PlannedMessage>();
  const scheduled: PlannedMessage[] = [];
  const channels: ChannelSpec[][] = [];
  let n = 0;
  const a: NotificationsAdapter & { store: typeof store; scheduled: typeof scheduled; channels: typeof channels } = {
    store, scheduled, channels,
    ensurePermission: async () => granted,
    permissionState: async () => (granted ? 'granted' : 'denied'),
    ensureChannels: async (specs) => { channels.push(specs); },
    cancelAllKompas: async () => { store.clear(); },
    schedule: async (m) => { const id = `n${++n}`; store.set(id, m); scheduled.push(m); return id; },
    list: async () => [...store].map(([id, m]) => ({ id, fireAt: m.fireAt, kind: m.kind })),
    onTap: () => () => {},
  };
  return a;
}
