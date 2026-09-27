import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { countUnreadAlerts } from '@/data/repos/alerts';
import { useClock } from '@/lib/clock';
import { useSession } from '@/state/session';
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
  const now = useClock(); // a scheduled alert counts from its time on (Phase 6a)
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const { data } = useQuery({
    // [name, demo, state, lang, …] convention (repo-wide): the fetched count itself isn't
    // language-dependent, but `lang` stays in the key for consistency with every other hook here.
    queryKey: ['inboxUnread', demo, state, lang],
    queryFn: () => countUnreadAlerts(getDb(), now),
  });
  const unread = data ?? 0;
  return [
    { name: 'bell', onPress: () => router.push('/inbox'), count: unread, label: unread > 0 ? inboxUnreadCopy(unread, lang) : t('inbox', lang) },
    { name: 'chat', onPress: () => router.push('/chat'), label: t('chat', lang) },
    ...(withSettings ? [{ name: 'settings' as const, onPress: () => router.push('/settings'), label: t('instellingen', lang) }] : []),
  ];
}
