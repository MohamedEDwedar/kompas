import type { Planned } from '@/services/notifications/plan';

// The side of local notifications that touches the OS (Phase 6a Task 7). Platform.OS checks live only in
// src/platform (§28.1 rule 1).
export interface NotificationTap { route: string | null; alertId: number | null }
export interface NotificationsAdapter {
  ensurePermission(): Promise<boolean>;
  ensureChannels(): Promise<void>; // Android: kompas-info (default), kompas-warn (high), kompas-critical (max, bypasses Do Not Disturb)
  cancelAllKompas(): Promise<void>; // every scheduled notification whose data.app is 'kompas'
  schedule(p: Planned): Promise<string>; // the platform's identifier
  list(): Promise<{ id: string; fireAt: Date | null; kind: string }[]>; // Diagnostics
  permissionState(): Promise<'granted' | 'denied' | 'undetermined'>;
  onTap(handler: (tap: NotificationTap) => void): () => void; // taps while running, and the one that cold-started the app
}
