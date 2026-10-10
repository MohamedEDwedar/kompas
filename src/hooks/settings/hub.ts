// Settings view models, one file per screen (hub, banks, bankDetail, aspsps, receiptSources, mail, ai, backup, notifications,
// diagnostics, about). A pure builder per screen takes `lang` explicitly (testable without React) and a thin useXxx() hook
// reads useSession. Demo mode reads the prototype's fixture synchronously (the visual gate sees it on the first frame); a
// real database goes through useSettingsData.ts's snapshot and shows the truthful state.
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { brand } from './brand';
import Constants from 'expo-constants';
import { t, tr } from '@/i18n';
import { connectionsCount, languageTheme, lastBackup, mailboxSummary, quietHoursValue, receiptSourcesState, memberCount } from '@/i18n/compose';
import { useSettingsSnapshot, type SettingsSnapshot } from '../useSettingsData';
import { amsterdamDay, formatTime, relativeDay } from '@/lib/dates';
import { useClock } from '@/lib/clock';
import { categoryColor } from '@/lib/theme';
import { useSession, type Lang, type ThemeMode } from '@/state/session';
import type { IconName } from '@/components/icons.gen';
import { descriptors } from '@/integrations/receipts/registry';
import { providerName } from './ai';

// ---------------------------------------------------------------------------------------------
// Hub (prototype/parts/4-insights-settings.html:132-151, Screen/Settings)
// ---------------------------------------------------------------------------------------------
export type HubKey =
  | 'server' | 'banks' | 'receipts' | 'mail' | 'ai' | 'import' | 'backup' | 'sharing' | 'reset' | 'telegram'
  | 'notifications' | 'language' | 'diagnostics' | 'about';

export interface HubRow {
  key: HubKey;
  label: string;
  value: string;
  tile: { icon: IconName; color: string };
  route: string;
  demoOnly?: boolean;
}

const HUB_ROUTES: Record<HubKey, string> = {
  server: '/settings',
  banks: '/settings/sources/banks',
  receipts: '/settings/sources/shops',
  mail: '/settings/sources/email',
  ai: '/settings/assistant',
  import: '/settings/sources/import',
  backup: '/settings/backup',
  sharing: '/settings/household',
  reset: '/settings/reset',
  telegram: '/settings',
  notifications: '/settings/notifications',
  language: '/settings/language',
  diagnostics: '/settings/diagnostics',
  about: '/settings/about',
};

// icon/tile-colour pairs read off the prototype's `--c:var(--cat-*)`/`--c:var(--color-brand)` per row
// (line 137-148); label/value per the task-2 brief's exact list.
//
// AI/Telegram labels: 'ai'/'telegram' ids don't exist in i18n/nl.json or design/strings.json (checked;
// 'bank'/'test' do, despite en:null, via t()'s Dutch fallback). Checked the actual rendering instead of
// guessing (fix-round-1 review): design/reference/{en,nl,ar}/settings.png all three show the bare
// literals "AI" and "Telegram" (prototype/parts/4-insights-settings.html:141,144 — no dict entry to
// translate them means the prototype's own JS falls back to the Dutch source unchanged, in every
// language) — so `tr('AI', lang)` / `tr('Telegram', lang)` is the right port, not a design-change gap.
const HUB_DEFS: {
  key: HubKey; label: (lang: Lang) => string; icon: IconName; tileColor: () => string; value: (lang: Lang) => string; demoOnly?: boolean;
}[] = [
  { key: 'server', label: (l) => t('server', l), icon: 'settings', tileColor: () => categoryColor('contracten'), value: (l) => t('connected-42-ms', l), demoOnly: true },
  { key: 'banks', label: (l) => t('banks', l), icon: 'bank', tileColor: brand, value: (l) => t('2-connections-1-expiring', l) },
  { key: 'receipts', label: (l) => t('receipts', l), icon: 'receipt', tileColor: () => categoryColor(CATEGORY_KEY.eatingOut), value: (l) => t('lidl-ah-jumbo', l) },
  // task-3 review fix-round-1: the hub row's literal DOM text is capitalised "E-mail"
  // (prototype/parts/4-insights-settings.html:141) — a DIFFERENT source string from the lowercase
  // "e-mail" this used to read, and design/strings.json only ever carried the lowercase one because
  // extract.mjs's id-dedup silently overwrote "E-mail"'s entry with an unrelated third string
  // ("E-mail · 2") that happened to collide on the same counter-generated id (fixed in extract.mjs —
  // see its comment there; regenerated design/strings.json + i18n/*.json). "E-mail" now has its own id,
  // 'e-mail-2', carrying exactly the triple this row needs (en/nl "E-mail", ar "البريد الإلكتروني",
  // matching design/reference/*/settings.png in all three languages) — no more per-language branch.
  { key: 'mail', label: (l) => t('e-mail-2', l), icon: 'chat', tileColor: () => categoryColor(CATEGORY_KEY.outstanding), value: (l) => t('gmail-12-senders', l) },
  { key: 'ai', label: (l) => tr('AI', l), icon: 'zap', tileColor: () => categoryColor(CATEGORY_KEY.clothing), value: (l) => tr('DeepSeek', l) },
  { key: 'import', label: (l) => t('import', l), icon: 'upload', tileColor: () => categoryColor(CATEGORY_KEY.housing), value: (l) => tr('CAMT', l) },
  { key: 'backup', label: (l) => t('backup', l), icon: 'shield', tileColor: () => categoryColor(CATEGORY_KEY.income), value: (l) => t('last-today-14-02', l) },
  { key: 'sharing', label: (l) => t('sharing', l), icon: 'users', tileColor: () => categoryColor('vers'), value: (l) => memberCount(2, l) },
  // Reset data (Oct 2026): start over per area or all at once.
  { key: 'reset', label: (l) => t('reset-data', l), icon: 'trash', tileColor: () => categoryColor(CATEGORY_KEY.other), value: () => '' },
  { key: 'telegram', label: (l) => tr('Telegram', l), icon: 'send', tileColor: () => categoryColor(CATEGORY_KEY.transport), value: (l) => tr('@kompas_mo_bot', l), demoOnly: true },
  { key: 'notifications', label: (l) => t('notifications', l), icon: 'bell', tileColor: () => categoryColor('potjes'), value: (l) => t('quiet-22-00-07-00', l) },
  { key: 'language', label: (l) => t('language-theme', l), icon: 'globe', tileColor: () => categoryColor(CATEGORY_KEY.transport), value: (l) => t('english-light', l) },
  { key: 'diagnostics', label: (l) => t('diagnostics', l), icon: 'activity', tileColor: () => categoryColor(CATEGORY_KEY.other), value: () => '' },
  { key: 'about', label: (l) => t('about', l), icon: 'kompas', tileColor: brand, value: (l) => t('kompas-0-1', l) },
];

// Outside demo each value is what the database really holds (closeout B): a login, mailbox or key that is not set
// up reads "Nothing yet".
export interface HubReal { snap: SettingsSnapshot; themeMode: ThemeMode; now: Date; version: string }
function realHubValue(key: HubKey, lang: Lang, r: HubReal): string {
  const nothing = t('nothing-yet', lang);
  switch (key) {
    case 'banks': return r.snap.connections.length ? connectionsCount(r.snap.connections.length, lang) : nothing;
    case 'receipts': return receiptSourcesState(descriptors().filter((d) => d.kind === 'store').map((d) => ({ label: d.shortName, on: !!r.snap.receiptSources[d.id] })), lang);
    case 'mail': return r.snap.receiptSources.mail.connected ? mailboxSummary(r.snap.receiptSources.mail.providers, r.snap.receiptSources.mail.senders, lang) : nothing;
    case 'sharing': return r.snap.shareMembers ? memberCount(r.snap.shareMembers, lang) : nothing;
    case 'ai': return r.snap.ai.categorise ? providerName(r.snap.ai.categorise.providerId) : nothing;
    case 'import': return tr('CAMT', lang);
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
  return HUB_DEFS.filter((d) => demo || !d.demoOnly).map((d) => ({
    key: d.key,
    label: d.label(lang),
    // Outside demo, values are blank until the snapshot has loaded.
    value: demo ? d.value(lang) : real ? realHubValue(d.key, lang, real) : '',
    tile: { icon: d.icon, color: d.tileColor() },
    route: HUB_ROUTES[d.key],
    demoOnly: d.demoOnly,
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
