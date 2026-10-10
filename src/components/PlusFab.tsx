import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from './Icon';
import { Press } from './primitives/Pressable';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';
import { useOverlay } from '@/state/overlay';
import { color as palette } from '@theme';
import { useIsFabRoot } from '@/navigation/fabRoots';
import { t } from '@/i18n';
import { useSession } from '@/state/session';

// The + button (Clarity C3, spec section 1): above the tab bar at the end edge (right in LTR, left in RTL) on the area roots in
// FAB_ROOTS (src/navigation/fabRoots.ts). Shopping has its own add row and no button; a pushed screen has none. It is mounted beside the tabs (app/(tabs)/_layout.tsx),
// not inside the bar, because Android only delivers touches inside a parent's bounds.
const BAR = 74; // TabBar's height without the device's bottom inset

export function PlusFab() {
  const onFabRoot = useIsFabRoot();
  const { size, shadow, color } = useTheme();
  const insets = useSafeAreaInsets();
  const openSheet = useOverlay((s) => s.openSheet);
  const lang = useSession((s) => s.lang);
  if (!onFabRoot) return null;
  return (
    <Press
      testID="plus-fab"
      accessibilityLabel={t('add', lang)}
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
