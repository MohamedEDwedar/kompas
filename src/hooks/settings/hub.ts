// Settings view models, one file per screen (hub, banks, bankDetail, aspsps, receiptSources, mail, ai, backup, notifications,
// diagnostics, about). A pure builder per screen takes `lang` explicitly (testable without React) and a thin useXxx() hook
// reads useSession. Demo mode reads the prototype's fixture synchronously (the visual gate sees it on the first frame); a
// real database goes through useSettingsData.ts's snapshot and shows the truthful state.
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { brand } from './brand';
import Constants from 'expo-constants';
import { t, tr } from '@/i18n';
import { connectedCount, languageTheme, lastBackup, quietHoursValue, memberCount } from '@/i18n/compose';
import { useSettingsSnapshot, type SettingsSnapshot } from '../useSettingsData';
import { amsterdamDay, formatTime, relativeDay } from '@/lib/dates';
import { useClock } from '@/lib/clock';
import { categoryColor } from '@/lib/theme';
import { useSession, type Lang, type ThemeMode } from '@/state/session';
import type { IconName } from '@/components/icons.gen';
import { descriptors } from '@/integrations/receipts/registry';
import { providerName } from './ai';

// ---------------------------------------------------------------------------------------------
// Hub (prototype/parts/areas/settings-screens.html, Screen/Settings)
// ---------------------------------------------------------------------------------------------
export type HubKey = 'sources' | 'assistant' | 'household' | 'notifications' | 'backup' | 'language' | 'about' | 'diagnostics';

export interface HubRow {
  key: HubKey;
  label: string;
  value: string;
  tile: { icon: IconName; color: string };
  route: string;
}

const HUB_ROUTES: Record<HubKey, string> = {
  sources: '/settings/sources',
  assistant: '/settings/assistant',
  household: '/settings/household',
  notifications: '/settings/notifications',
  backup: '/settings/backup',
  language: '/settings/language',
  diagnostics: '/settings/diagnostics',
  about: '/settings/about',
};

// Eight rows, in the order of the C2 frame (design/reference/<lang>/settings.png; prototype/parts/areas/settings-screens.html).
// 'AI'/'Telegram' literals are gone with their rows; Server and Telegram were demo-only and left the hub.
const HUB_DEFS: { key: HubKey; label: (lang: Lang) => string; icon: IconName; tileColor: () => string; value: (lang: Lang) => string }[] = [
  { key: 'sources', label: (l) => t('sources', l), icon: 'cloud', tileColor: brand, value: (l) => connectedCount(4, l) },
  { key: 'assistant', label: (l) => t('assistant', l), icon: 'zap', tileColor: () => categoryColor(CATEGORY_KEY.clothing), value: (l) => tr('DeepSeek', l) },
  { key: 'household', label: (l) => t('household-2', l), icon: 'users', tileColor: () => categoryColor('vers'), value: (l) => memberCount(2, l) },
  { key: 'notifications', label: (l) => t('notifications', l), icon: 'bell', tileColor: () => categoryColor('potjes'), value: (l) => t('quiet-22-00-07-00', l) },
  { key: 'backup', label: (l) => t('backup', l), icon: 'shield', tileColor: () => categoryColor(CATEGORY_KEY.income), value: (l) => t('last-today-14-02', l) },
  { key: 'language', label: (l) => t('language', l), icon: 'globe', tileColor: () => categoryColor(CATEGORY_KEY.transport), value: (l) => t('english-light', l) },
  { key: 'about', label: (l) => t('about', l), icon: 'kompas', tileColor: brand, value: (l) => t('kompas-0-1', l) },
  { key: 'diagnostics', label: (l) => t('diagnostics', l), icon: 'activity', tileColor: () => categoryColor(CATEGORY_KEY.other), value: () => '' },
];

// Outside demo each value is what the database really holds (closeout B): a login, mailbox or key that is not set
// up reads "Nothing yet".
export interface HubReal { snap: SettingsSnapshot; themeMode: ThemeMode; now: Date; version: string }
function realHubValue(key: HubKey, lang: Lang, r: HubReal): string {
  const nothing = t('nothing-yet', lang);
  switch (key) {
    case 'sources': {
      const stores = descriptors().filter((d) => d.kind === 'store');
      const n = r.snap.connections.length + stores.filter((d) => !!r.snap.receiptSources[d.id]).length + (r.snap.receiptSources.mail.connected ? 1 : 0);
      return n ? connectedCount(n, lang) : nothing;
    }
    case 'household': return r.snap.shareMembers ? memberCount(r.snap.shareMembers, lang) : nothing;
    case 'assistant': return r.snap.ai.categorise ? providerName(r.snap.ai.categorise.providerId) : nothing;
    case 'backup': {
      const at = r.snap.backup.lastAt;
      return at ? lastBackup(relativeDay(amsterdamDay(new Date(at)), r.now, 'en'), formatTime(at, lang), lang) : nothing;
    }
    // 22:00–07:00 is the real default (docs/DECISIONS.md, defaults implied by the owner's answers).
    case 'notifications': return quietHoursValue(r.snap.quiet?.from ?? '22:00', r.snap.quiet?.to ?? '07:00', lang);
    case 'language': return languageTheme(lang, r.themeMode, lang);
    case 'about': return tr(`Kompas ${r.version}`, lang);
    default: return '';
  }
}

export function hubRows({ demo, lang, real }: { demo: boolean; lang: Lang; real?: HubReal }): HubRow[] {
  return HUB_DEFS.map((d) => ({
    key: d.key,
    label: d.label(lang),
    // Outside demo, values are blank until the snapshot has loaded.
    value: demo ? d.value(lang) : real ? realHubValue(d.key, lang, real) : '',
    tile: { icon: d.icon, color: d.tileColor() },
    route: HUB_ROUTES[d.key],
  }));
}

export function useSettingsHub(): { rows: HubRow[] } {
  const demo = useSession((s) => s.demo);
  const lang = useSession((s) => s.lang);
  const themeMode = useSession((s) => s.themeMode);
  const now = useClock();
  const snap = useSettingsSnapshot();
  const real = snap ? { snap, themeMode, now, version: Constants.expoConfig?.version ?? '' } : undefined;
  return { rows: hubRows({ demo, lang, real }) };
}
