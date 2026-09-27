import type { Db } from '@/data/db';
import { getSetting, setSetting } from '@/data/repos/settings';
import type { AlertKind } from '@/services/alerts/types';

export { muteFor24h } from '@/data/repos/settings';

// Settings → Meldingen (Phase 6a Task 5) over the keys D3 already writes: `notifications.kinds` (per group),
// `notifications.quiet` ({ from, to } 'HH:MM') and `notifications.mutedUntil` (ISO).
export type KindGroup = 'daily' | 'fixed' | 'payday' | 'wishes' | 'contracts' | 'bank';
export interface NotificationSettings { groups: Record<KindGroup, boolean>; quiet: { from: string; to: string }; mutedUntil: string | null }

// The owner's defaults (DECISIONS: quiet 22:00–07:00; every kind on except contracts, as the prototype shows).
export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  groups: { daily: true, fixed: true, payday: true, wishes: true, contracts: false, bank: true },
  quiet: { from: '22:00', to: '07:00' },
  mutedUntil: null,
};

const GROUP: Partial<Record<AlertKind, KindGroup>> = {
  daily_allowance: 'daily', stale_data: 'daily',
  commitment_due: 'fixed', commitment_risk: 'fixed', commitment_missing: 'fixed', liability_due: 'fixed',
  payday_save: 'payday', savings_not_moved: 'payday', income_missing: 'payday',
  wish_decide: 'wishes', weekly_review: 'wishes',
  contract_expiring: 'contracts',
  bank_session_expiring: 'bank',
};
/** The Meldingen toggle a kind belongs to; null for inbox-only kinds. */
export const groupOf = (kind: AlertKind): KindGroup | null => GROUP[kind] ?? null;

export async function getNotificationSettings(db: Db): Promise<NotificationSettings> {
  const [groups, quiet, mutedUntil] = await Promise.all([
    getSetting<Partial<Record<KindGroup, boolean>>>(db, 'notifications.kinds'),
    getSetting<{ from: string; to: string }>(db, 'notifications.quiet'),
    getSetting<string>(db, 'notifications.mutedUntil'),
  ]);
  return {
    groups: { ...DEFAULT_NOTIFICATION_SETTINGS.groups, ...(groups ?? {}) },
    quiet: quiet ?? DEFAULT_NOTIFICATION_SETTINGS.quiet,
    mutedUntil: mutedUntil ?? null,
  };
}

export async function setNotificationSettings(db: Db, patch: Partial<NotificationSettings>): Promise<void> {
  if (patch.groups) await setSetting(db, 'notifications.kinds', patch.groups);
  if (patch.quiet) await setSetting(db, 'notifications.quiet', patch.quiet);
  if (patch.mutedUntil !== undefined) await setSetting(db, 'notifications.mutedUntil', patch.mutedUntil);
}
