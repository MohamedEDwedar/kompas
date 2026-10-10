import { t } from '@/i18n';
import { useSettingsSnapshot, type SettingsSnapshot } from '../useSettingsData';
import { useSession, type Lang } from '@/state/session';

// ---------------------------------------------------------------------------------------------
// Notifications (prototype/parts/4-insights-settings.html:255-284, Screen/SettingsNotifications)
// ---------------------------------------------------------------------------------------------
export interface NotificationSettingsModel {
  quiet: { from: string; to: string };
  kinds: { key: string; label: string; on: boolean }[];
  previews: { app: string; title: string; body: string; action?: string }[];
}
export function notificationSettingsModel(lang: Lang): NotificationSettingsModel {
  return {
    quiet: { from: '22:00', to: '07:00' },
    kinds: [
      { key: 'daily', label: t('left-to-spend-per-day', lang), on: true },
      { key: 'fixed', label: t('fixed-costs', lang), on: true },
      { key: 'payday', label: t('income-savings', lang), on: true },
      { key: 'wishes', label: t('wishes-weekly-look-ahead', lang), on: true },
      { key: 'contracts', label: t('fixed-costs-ending', lang), on: false },
      { key: 'bank', label: t('bank', lang), on: true },
    ],
    previews: [
      { app: t('kompas-now', lang), title: t('eur-23-today', lang), body: t('11-days-to-payday-fixed-costs-are-covered', lang) },
      { app: t('kompas-08-00', lang), title: t('sneakers-eur-80-beslis-nu', lang), body: t('fits-what-you-can-spend-today-eur-23', lang), action: t('decide', lang) },
      { app: t('kompas-07-30', lang), title: t('rent-eur-1-150-on-thursday', lang), body: t('balance-after-other-fixed-costs-eur-1-340', lang) },
      { app: t('kompas-now', lang), title: t('rent-is-at-risk', lang), body: t('on-thursday-you-are-eur-210-short-open-kompas-fo', lang), action: t('open', lang) },
      { app: t('kompas-08-00', lang), title: t('income-expected-today', lang), body: t('set-eur-250-aside-for-buffer', lang), action: t('open-abn-amro', lang) },
      { app: t('kompas-sun-18-00', lang), title: t('weekly-look-ahead-ready', lang), body: t('2-minutes-4-transactions-to-categorise-2', lang), action: t('open', lang) },
      { app: t('kompas-09-00', lang), title: t('energy-contract-ends-on-1-mar', lang), body: t('notice-period-until-30-jan-compare-providers', lang) },
      { app: t('kompas-09-00', lang), title: t('bank-connection-expires-in-3-days', lang), body: t('renew-your-consent-in-settings', lang), action: t('renew', lang) },
      { app: t('kompas-09-00', lang), title: t('kompas-has-not-updated-for-3-days', lang), body: t('open-the-app-to-fetch-your-transactions', lang) },
    ],
  };
}
// Real data (closeout C): the stored quiet hours and kind toggles (`notifications.quiet`,
// `notifications.kinds`, keyed by Phase 6a's KindGroup names), else the defaults, which are the owner's
// (docs/DECISIONS.md: quiet 22:00–07:00; every kind on except contracts, as the prototype shows). The
// preview cards are the prototype's static "Zo zien ze eruit" examples of the notification style, not
// data, so they show in both modes.
export function realNotificationSettings(snap: SettingsSnapshot, lang: Lang): NotificationSettingsModel {
  const base = notificationSettingsModel(lang);
  return {
    ...base,
    quiet: snap.quiet ?? base.quiet,
    kinds: base.kinds.map((k) => ({ ...k, on: snap.notificationKinds?.[k.key] ?? k.on })),
  };
}
export function useNotificationSettings(): NotificationSettingsModel | undefined {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const snap = useSettingsSnapshot();
  return demo ? notificationSettingsModel(lang) : snap && realNotificationSettings(snap, lang);
}
