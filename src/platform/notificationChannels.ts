import type { ChannelSpec } from './notificationsTypes';

// The Android channels devices already hold: ids and importances must never change (the OS keeps the user's per-channel choices).
export const CHANNELS: { id: string; importance: ChannelSpec['importance']; bypassDnd?: boolean }[] = [
  { id: 'kompas-info', importance: 'default' },
  { id: 'kompas-warn', importance: 'high' },
  { id: 'kompas-critical', importance: 'max', bypassDnd: true },
];
