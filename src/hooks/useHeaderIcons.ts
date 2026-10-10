import { useRouter } from 'expo-router';
import { useSession } from '@/state/session';
import { useUnreadAlertCount } from './useUnreadAlertCount';
import { t } from '@/i18n';
import { inboxUnread as inboxUnreadCopy } from '@/i18n/compose';
import type { IconName } from '@/components/icons.gen';

export interface HeaderIcon { name: IconName; onPress: () => void; count?: number; label: string }

// Every top-level tab screen's BrandBar shows the bell/chat cluster (prototype/parts/7-js.html "brand
// in every header": `$$('.screen').forEach(...)` injects it for every screen with a plain `.header`);
// shared here so Today and Transactions (and later Plan/Insights) query the same unread count once
// instead of each screen computing its own. task-9-fix-round-3: that same injector only gives Today
// (and Today-FirstRun) a *third*, settings icon — they're the only two screens that hand-author their
// own `.h-icons` with all three buttons (2-shell.html:65-69,111-114); every other screen falls through
// to the injector's default, bell+chat only. `withSettings` reproduces that split instead of showing
// settings everywhere.
export function useHeaderIcons(withSettings = false): HeaderIcon[] {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const unread = useUnreadAlertCount();
  return [
    { name: 'bell', onPress: () => router.push('/inbox'), count: unread, label: unread > 0 ? inboxUnreadCopy(unread, lang) : t('inbox', lang) },
    { name: 'chat', onPress: () => router.push('/assistant'), label: t('chat', lang) },
    ...(withSettings ? [{ name: 'settings' as const, onPress: () => router.push('/settings'), label: t('settings', lang) }] : []),
  ];
}
