import type { BottomTabBarProps } from 'expo-router/tabs';
import { LinearGradient } from 'expo-linear-gradient';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Icon } from './Icon';
import type { IconName } from './icons.gen';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';
import { color as palette } from '@theme';
import { t } from '@/i18n';

const TABS = {
  index: { icon: 'sun', labelId: 'today' },
  transactions: { icon: 'tx', labelId: 'transactions' },
  plan: { icon: 'plan', labelId: 'plan' },
  insights: { icon: 'insight', labelId: 'insights' },
} satisfies Record<string, { icon: IconName; labelId: string }>;

// The hidden (tabs) routes: pushed screens that keep the bar mounted but have no button of their own.
// app/(tabs)/_layout.tsx registers one `href: null` screen per key; the value is the tab its prototype
// screen's `data-tab` shows active (task-11 fix-round-1; D3 ruling 7: every Settings screen is `data-tab="today"`,
// prototype/parts/4-insights-settings.html:132 etc.). Adding a hidden route is one line here.
export const HIDDEN_ROUTES: Record<string, keyof typeof TABS> = {
  inbox: 'index',
  todo: 'index',
  chat: 'index',
  'receipts/[id]': 'transactions',
  'purchases/[id]': 'transactions',
  settings: 'index',
  // Winkels (stores spec §3): the list and a store's page, one nested stack, reached from the side navigation.
  stores: 'index',
  // Shopping list: the overview and a list's pages, one nested stack, reached from the side navigation.
  lists: 'index',
};

export function TabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const { color, size, shadow } = useTheme();
  const insets = useSafeAreaInsets();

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

        if (route.name === 'scan') {
          return (
            <View key={route.key} style={{ width: 72, alignItems: 'center', justifyContent: 'center' }}>
              <Press
                onPress={onPress}
                accessibilityRole="button"
                accessibilityLabel={t('scan-receipt')}
                style={{
                  width: size.fab,
                  height: size.fab,
                  borderRadius: size.fab / 2,
                  marginTop: -18,
                  ...boxShadow(shadow.fab),
                }}
              >
                <LinearGradient
                  colors={[color['hero-2'], color['brand-deep']]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={{ width: size.fab, height: size.fab, borderRadius: size.fab / 2, alignItems: 'center', justifyContent: 'center' }}
                >
                  {/* 1-head.html:145 `.fab svg{width:26px;height:26px;stroke-width:2.25}` */}
                  <Icon name="plus" size={26} color={palette.light['on-brand']} strokeWidth={2.25} />
                </LinearGradient>
              </Press>
            </View>
          );
        }

        const tab = TABS[route.name as keyof typeof TABS];
        if (!tab) return null;
        return (
          <Press
            key={route.key}
            onPress={onPress}
            accessibilityRole="tab"
            accessibilityState={{ selected: isFocused }}
            accessibilityLabel={t(tab.labelId)}
            style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2 }}
          >
            {/* kompas-ui-spec.md §12 item 14: the active tab carries a 3-px brand north index on the bar's top edge. */}
            {isFocused && <View testID="tab-north" style={{ position: 'absolute', top: -1, width: 18, height: 3, borderBottomLeftRadius: 3, borderBottomRightRadius: 3, backgroundColor: color.brand }} />}
            <View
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
            <Txt weight={isFocused ? '500' : '400'} color={isFocused ? color.brand : color['ink-2']} textStyle={{ fontSize: 12, lineHeight: 16 }}>
              {t(tab.labelId)}
            </Txt>
          </Press>
        );
      })}
    </View>
  );
}
