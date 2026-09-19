import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { countUnreadAlerts } from '@/data/repos/alerts';
import { useSession } from '@/state/session';
import { t } from '@/i18n';
import { inboxUnread as inboxUnreadCopy } from '@/i18n/compose';
import type { IconName } from '@/components/icons.gen';

export interface HeaderIcon { name: IconName; onPress: () => void; count?: number; label: string }

// Every top-level tab screen's BrandBar shows the same bell/chat/settings cluster (prototype/parts/
// 7-js.html "brand in every header"); shared here so Today and Transactions (and later Plan/Insights)
// query the same unread count once instead of each screen computing its own.
export function useHeaderIcons(): HeaderIcon[] {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const { data } = useQuery({
    // [name, demo, state, lang, …] convention (repo-wide): the fetched count itself isn't
    // language-dependent, but `lang` stays in the key for consistency with every other hook here.
    queryKey: ['inboxUnread', demo, state, lang],
    queryFn: () => countUnreadAlerts(getDb()),
  });
  const unread = data ?? 0;
  return [
    { name: 'bell', onPress: () => router.push('/inbox'), count: unread, label: unread > 0 ? inboxUnreadCopy(unread, lang) : t('inbox', lang) },
    { name: 'chat', onPress: () => router.push('/chat'), label: t('chat', lang) },
    { name: 'settings', onPress: () => router.push('/settings'), label: t('instellingen', lang) },
  ];
}
