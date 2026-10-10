import { t } from '@/i18n';
import type { Lang } from '@/state/session';

// Demo rows of Settings → Bonnen (prototype/parts/4-insights-settings.html:174-188, Screen/SettingsReceipts).
export interface ReceiptSourceRow {
  name: string; status?: string; sub: string; action?: { label: string; kind: 'logout' | 'login' | 'manage' };
  // Phase 7: the chip's tone (a failing store is 'tight') and the store the row's action is for.
  tone?: 'fine' | 'tight'; source?: string;
}
export function receiptSourcesModel(lang: Lang): ReceiptSourceRow[] {
  return [
    { name: 'Lidl Plus', status: t('signed-in', lang), sub: t('last-sync-13-58-12-receipts', lang), action: { label: t('sign-out', lang), kind: 'logout' } },
    { name: 'Albert Heijn', status: t('signed-in', lang), sub: t('last-sync-13-58-9-receipts', lang), action: { label: t('sign-out', lang), kind: 'logout' } },
    { name: 'Jumbo', sub: t('receipts-from-the-shop-and-its-website', lang), action: { label: t('sign-in', lang), kind: 'login' }, source: 'jumbo' },
    { name: t('photo', lang), status: t('always-on', lang), sub: t('scan-with-the-camera-3-receipts-this-period', lang) },
    { name: t('e-mail-2', lang), status: t('connected', lang), sub: t('receipts-from-approved-senders-4-this-period', lang), action: { label: t('manage', lang), kind: 'manage' } },
  ];
}
