import { LinearGradient } from 'expo-linear-gradient';
import { usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from './Icon';
import { Press } from './primitives/Pressable';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';
import { useOverlay } from '@/state/overlay';
import { color as palette } from '@theme';
import { t } from '@/i18n';

// The + button (Clarity C3, spec section 1): above the tab bar at the end edge (right in LTR, left in RTL) on the four area roots
// that have it. Shopping has its own add row and no button; a pushed screen has none. It is mounted beside the tabs (app/(tabs)/_layout.tsx),
// not inside the bar, because Android only delivers touches inside a parent's bounds.
export const FAB_ROOTS: readonly string[] = ['/', '/money', '/plan', '/agenda'];
const BAR = 74; // TabBar's height without the device's bottom inset

export function PlusFab() {
  const pathname = usePathname();
  const { size, shadow, color } = useTheme();
  const insets = useSafeAreaInsets();
  const openSheet = useOverlay((s) => s.openSheet);
  if (!FAB_ROOTS.includes(pathname)) return null;
  return (
    <Press
      testID="plus-fab"
      accessibilityLabel={t('add')}
      onPress={() => openSheet('plus')}
      style={{ position: 'absolute', end: 16, bottom: BAR + insets.bottom + 16, width: size.fab, height: size.fab, borderRadius: size.fab / 2, ...boxShadow(shadow.fab) }}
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
  );
}
