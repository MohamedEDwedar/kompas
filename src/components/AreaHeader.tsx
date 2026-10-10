import { useRef } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Txt } from './primitives/Txt';
import { IconButton } from './IconButton';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useUnreadAlertCount } from '@/hooks/useUnreadAlertCount';
import { t } from '@/i18n';
import { inboxUnread } from '@/i18n/compose';
import { color as palette } from '@theme';

// The header of every area root (prototype frame AreaHeader, Clarity C2): the menu button first (it opens the side menu), the
// profile icon (it opens Settings), the area title, then at the end the Inbox bell with its unread count and the Assistant.
// `light`: on the Today sky (white title, glass buttons). The row mirrors by itself in RTL.
export function AreaHeader({ title, light }: { title: string; light?: boolean }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const openSheet = useOverlay((s) => s.openSheet);
  const menuRef = useRef<View>(null);
  const unread = useUnreadAlertCount();
  const { space } = useTheme();
  return (
    <View testID="area-header" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 12, paddingHorizontal: space.screen, paddingBottom: light ? 0 : 8 }}>
      <IconButton ref={menuRef} testID="header-menu" name="menu" label={t('menu', lang)} glass={light} hitSlop={2} onPress={() => openSheet('menu', { returnFocus: menuRef.current })} />
      <IconButton name="user" label={t('settings', lang)} glass={light} onPress={() => router.push('/settings')} />
      <Txt style="title" numberOfLines={1} color={light ? palette.light['on-brand'] : undefined} textStyle={{ flex: 1, minWidth: 0 }}>{title}</Txt>
      <View style={{ flexDirection: 'row', gap: 8, marginEnd: -8 }}>
        <IconButton name="bell" count={unread} glass={light} label={unread > 0 ? inboxUnread(unread, lang) : t('inbox', lang)} onPress={() => router.push('/inbox')} />
        <IconButton name="sparkle" glass={light} label={t('assistant', lang)} onPress={() => router.push('/assistant')} />
      </View>
    </View>
  );
}
