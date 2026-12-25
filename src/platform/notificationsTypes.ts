// The side of local notifications that touches the OS (Phase 6a Task 7). Platform.OS checks live only in
// src/platform (§28.1 rule 1).
// What the OS receives: the scheduler builds the strings, the adapter never touches copy or the language.
export interface PlannedMessage { alertId: number; kind: string; fireAt: Date; channel: string; route: string | null; title: string; body: string }
export interface ChannelSpec { id: string; name: string; importance: 'default' | 'high' | 'max'; bypassDnd?: boolean }
export interface NotificationTap { route: string | null; alertId: number | null }
export interface NotificationsAdapter {
  ensurePermission(): Promise<boolean>;
  ensureChannels(specs: ChannelSpec[]): Promise<void>; // Android: kompas-info (default), kompas-warn (high), kompas-critical (max, bypasses Do Not Disturb)
  cancelAllKompas(): Promise<void>; // every scheduled notification whose data.app is 'kompas'
  schedule(m: PlannedMessage): Promise<string>; // the platform's identifier
  list(): Promise<{ id: string; fireAt: Date | null; kind: string; title?: string }[]>; // Diagnostics
  permissionState(): Promise<'granted' | 'denied' | 'undetermined'>;
  onTap(handler: (tap: NotificationTap) => void): () => void; // taps while running, and the one that cold-started the app
}
