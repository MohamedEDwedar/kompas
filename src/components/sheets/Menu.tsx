import type { Ref } from 'react';
import { ScrollView, View } from 'react-native';
import { useRouter, usePathname, type Href } from 'expo-router';
import { Txt } from '../primitives/Txt';
import { Press } from '../primitives/Pressable';
import { Icon } from '../Icon';
import { Brand } from '../Brand';
import { useTheme } from '@/lib/theme';
import { t } from '@/i18n';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useOpenTaskCount } from '@/hooks/useTasks';
import { useUnreadAlertCount } from '@/hooks/useUnreadAlertCount';
import { FEATURES, SETTINGS_FEATURE, GROUP_LABEL, currentFeatureKey, type Feature, type FeatureGroup } from '@/navigation/features';

const GROUPS: FeatureGroup[] = ['money', 'todo', 'tools'];
type ViewRef = Ref<View>;

// Sheet/Menu (prototype/parts/5b-extra-sheets.html `sh-menu`): the side navigation's content — mark + wordmark,
// the three groups of src/navigation/features.ts, the Instellingen footer row. NavDrawer draws it in the start-edge
// panel. Choosing a row navigates, then closes; the current screen's row only closes.
export function Menu({ onClose, firstRowRef, onNavigate }: { onClose?: () => void; firstRowRef?: ViewRef; onNavigate?: () => void }) {
  const { color } = useTheme();
  const lang = useSession((s) => s.lang);
  const router = useRouter();
  const current = currentFeatureKey(usePathname());
  const closeSheet = useOverlay((s) => s.closeSheet);
  const openTasks = useOpenTaskCount();
  const unreadAlerts = useUnreadAlertCount();
  const counts = { openTasks, unreadAlerts };
  const close = onClose ?? closeSheet;
  const choose = (f: Feature) => {
    if (f.key !== current) {
      onNavigate?.();
      router.navigate(f.route as Href);
    }
    close();
  };
  const row = (f: Feature, ref?: ViewRef) => (
    <DrawerRow key={f.key} feature={f} label={t(f.labelId, lang)} selected={f.key === current} count={f.badge ? counts[f.badge] : undefined} onPress={() => choose(f)} rowRef={ref} />
  );
  return (
    <View style={{ flex: 1 }}>
      {/* .drawer-head: the 30 px mark and the wordmark (21/24 display), like BrandBar. */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 4, paddingHorizontal: 12, paddingBottom: 8 }}>
        <Brand size={30} />
        <Txt style="title" textStyle={{ fontSize: 21, lineHeight: 24, letterSpacing: -0.21 }}>{t('kompas', lang)}</Txt>
      </View>
      <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
        {GROUPS.map((g, gi) => (
          <View key={g}>
            <Txt testID={`drawer-group-${g}`} accessibilityRole="header" style="kicker" weight="600" color={color['ink-2']} textStyle={{ paddingTop: 16, paddingHorizontal: 12, paddingBottom: 4 }}>{t(GROUP_LABEL[g], lang)}</Txt>
            {FEATURES.filter((f) => f.group === g).map((f, i) => row(f, gi === 0 && i === 0 ? firstRowRef : undefined))}
          </View>
        ))}
      </ScrollView>
      <View style={{ borderTopWidth: 1, borderTopColor: color.rule, paddingTop: 8, marginTop: 8 }}>{row(SETTINGS_FEATURE)}</View>
    </View>
  );
}

// .drawer-row: 48 px, icon + label, radius.button; the current screen's row brand-soft with brand text and icon;
// a count as a brand pill with on-brand digits at the row's end.
function DrawerRow({ feature, label, selected, count, onPress, rowRef }: { feature: Feature; label: string; selected: boolean; count?: number; onPress: () => void; rowRef?: ViewRef }) {
  const { color, radius } = useTheme();
  const ink = selected ? color.brand : color.ink;
  return (
    <Press
      ref={rowRef}
      testID={`drawer-row-${feature.key}`}
      onPress={onPress}
      accessibilityRole="link"
      accessibilityState={{ selected }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 14, height: 48, paddingHorizontal: 12, borderRadius: radius.button, backgroundColor: selected ? color['brand-soft'] : undefined }}
    >
      <Icon name={feature.icon} color={selected ? color.brand : color['ink-2']} />
      <Txt style="section" weight={selected ? '600' : '500'} color={ink} numberOfLines={1} textStyle={{ flex: 1 }}>{label}</Txt>
      {typeof count === 'number' && count > 0 && (
        <View testID={`drawer-badge-${feature.key}`} style={{ minWidth: 22, height: 22, paddingHorizontal: 7, borderRadius: 11, backgroundColor: color.brand, alignItems: 'center', justifyContent: 'center' }}>
          <Txt style="small" weight="600" color={color['on-brand']} numeric textStyle={{ lineHeight: 22 }}>{count}</Txt>
        </View>
      )}
    </Press>
  );
}
