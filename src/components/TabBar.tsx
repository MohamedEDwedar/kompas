import type { BottomTabBarProps } from 'expo-router/build/react-navigation/bottom-tabs';
import { LinearGradient } from 'expo-linear-gradient';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Icon } from './Icon';
import type { IconName } from './icons.gen';
import { useTheme } from '@/lib/theme';
import { color as palette } from '@theme';
import { t } from '@/i18n';

const TABS: Record<string, { icon: IconName; labelId: string }> = {
  index: { icon: 'sun', labelId: 'vandaag' },
  transactions: { icon: 'tx', labelId: 'transacties' },
  plan: { icon: 'plan', labelId: 'plan' },
  insights: { icon: 'insight', labelId: 'inzicht' },
};

// The hidden (tabs) routes registered with `href: null` (app/(tabs)/_layout.tsx) have no button of their
// own — each maps to the tab its own prototype screen's `data-tab` shows active instead (task-11
// fix-round-1: Inbox/Chat → today; ReceiptDetail/PurchaseDetail → transactions).
const ACTIVE_TAB_OVERRIDE: Record<string, string> = {
  inbox: 'index',
  chat: 'index',
  'receipts/[id]': 'transactions',
  'purchases/[id]': 'transactions',
};

export function TabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const { color, size, shadow } = useTheme();
  const [fabShadow] = shadow.fab;
  const insets = useSafeAreaInsets();

  // A custom tabBar isn't hidden by the navigator for us (only the built-in BottomTabBar reads
  // tabBarStyle); the active screen's own options.tabBarStyle tells us to stay out of the way.
  const activeStyle = descriptors[state.routes[state.index].key]?.options.tabBarStyle;
  const flatStyle = Array.isArray(activeStyle) ? Object.assign({}, ...activeStyle) : activeStyle;
  if (flatStyle && typeof flatStyle === 'object' && 'display' in flatStyle && flatStyle.display === 'none') return null;
  const activeRouteName = state.routes[state.index].name;
  const highlightedName = ACTIVE_TAB_OVERRIDE[activeRouteName] ?? activeRouteName;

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
          if (!isFocused && !event.defaultPrevented) navigation.navigate(route.name);
        };

        if (route.name === 'scan') {
          return (
            <View key={route.key} style={{ width: 72, alignItems: 'center', justifyContent: 'center' }}>
              <Press
                onPress={onPress}
                accessibilityRole="button"
                accessibilityLabel={t('scan-bon')}
                style={{
                  width: size.fab,
                  height: size.fab,
                  borderRadius: size.fab / 2,
                  marginTop: -18,
                  shadowColor: fabShadow.color,
                  shadowOffset: { width: fabShadow.x, height: fabShadow.y },
                  shadowOpacity: 1,
                  shadowRadius: fabShadow.blur,
                  elevation: 8,
                }}
              >
                <LinearGradient
                  colors={[color['hero-2'], color['brand-deep']]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={{ width: size.fab, height: size.fab, borderRadius: size.fab / 2, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Icon name="plus" size={26} color={palette.light['on-brand']} strokeWidth={2.25} />
                </LinearGradient>
              </Press>
            </View>
          );
        }

        const tab = TABS[route.name];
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
