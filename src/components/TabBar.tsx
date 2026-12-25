import type { BottomTabBarProps } from 'expo-router/tabs';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Icon } from './Icon';
import type { IconName } from './icons.gen';
import { useTheme } from '@/lib/theme';
import { t } from '@/i18n';
import { useSession } from '@/state/session';

const TABS = {
  index: { icon: 'sun', labelId: 'today' },
  money: { icon: 'tx', labelId: 'money' },
  plan: { icon: 'plan', labelId: 'plan' },
  agenda: { icon: 'calendar', labelId: 'agenda' },
  shopping: { icon: 'cart', labelId: 'shopping' },
} satisfies Record<string, { icon: IconName; labelId: string }>;

// The hidden routes: pushed screens that keep the bar mounted but have no button; each shows the tab named here active.
// app/(tabs)/_layout.tsx registers one `href: null` screen per key. Settings, Inbox, Assistant and Scan are not areas, so they
// highlight Today (D3 ruling 7 kept). An area's own pages live in its stack and highlight their tab by being in it.
export const HIDDEN_ROUTES: Record<string, keyof typeof TABS> = {
  inbox: 'index',
  assistant: 'index',
  settings: 'index',
  scan: 'index',
};

export function TabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const { color, size } = useTheme();
  const insets = useSafeAreaInsets();
  const lang = useSession((s) => s.lang);

  // A custom tabBar isn't hidden by the navigator for us (only the built-in BottomTabBar reads
  // tabBarStyle); the active screen's own options.tabBarStyle tells us to stay out of the way.
  const activeStyle = descriptors[state.routes[state.index].key]?.options.tabBarStyle;
  const flatStyle = Array.isArray(activeStyle) ? Object.assign({}, ...activeStyle) : activeStyle;
  if (flatStyle && typeof flatStyle === 'object' && 'display' in flatStyle && flatStyle.display === 'none') return null;
  const activeRouteName = state.routes[state.index].name;
  // Styling and navigation are separate: a hidden route highlights its mapped tab, but pressing that tab
  // must still navigate, since the real focused route is the hidden one.
  const highlightedName: string = HIDDEN_ROUTES[activeRouteName] ?? activeRouteName;

  return (
    <View
      testID="tab-bar"
      style={{
        flexDirection: 'row',
        borderTopWidth: 1,
        borderTopColor: color.rule,
        backgroundColor: color.sheet,
        // The bar grows by the device's bottom inset (gesture handle / nav bar) so its own
        // background extends under it instead of the OS drawing the handle over the labels;
        // paddingBottom carries the same amount so the labels keep their original 6px offset
        // from the bar's top edge rather than sliding down into the reserved strip. Zero on
        // web (and any device with no gesture/nav bar), so the visual gate is untouched.
        height: 74 + insets.bottom,
        paddingBottom: 6 + insets.bottom,
      }}
    >
      {state.routes.map((route) => {
        const isFocused = route.name === highlightedName;
        const onPress = () => {
          const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (route.name !== activeRouteName && !event.defaultPrevented) navigation.navigate(route.name);
        };

        const tab = TABS[route.name as keyof typeof TABS];
        if (!tab) return null;
        return (
          <Press
            key={route.key}
            onPress={onPress}
            accessibilityRole="tab"
            accessibilityState={{ selected: isFocused }}
            accessibilityLabel={t(tab.labelId, lang)}
            style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2 }}
          >
            {/* kompas-ui-spec.md §12 item 14: the active tab carries a 3-px brand north index on the bar's top edge. */}
            {isFocused && <View testID="tab-north" style={{ position: 'absolute', top: -1, width: 18, height: 3, borderBottomLeftRadius: 3, borderBottomRightRadius: 3, backgroundColor: color.brand }} />}
            {/* collapsable={false}: Android makes no native view for a transparent View, and when a change of colour makes one,
                React Native 0.86 gives it only the changed props: the pill would lose its radius. */}
            <View
              collapsable={false}
              style={{
                width: 48,
                height: 30,
                borderRadius: 15,
                paddingHorizontal: 12,
                paddingVertical: 3,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: isFocused ? color['brand-soft'] : 'transparent',
              }}
            >
              <Icon name={tab.icon} size={size['icon-tab']} color={isFocused ? color.brand : color['ink-2']} strokeWidth={isFocused ? 2 : 1.75} />
            </View>
            {/* Five labels share the width: at 200 % one broke inside a word. This is what fits the narrowest phone; the bar keeps its height. */}
            <Txt numberOfLines={1} maxFontSizeMultiplier={1.4} weight={isFocused ? '500' : '400'} color={isFocused ? color.brand : color['ink-2']} textStyle={{ fontSize: 12, lineHeight: 16 }}>
              {t(tab.labelId, lang)}
            </Txt>
          </Press>
        );
      })}
    </View>
  );
}
