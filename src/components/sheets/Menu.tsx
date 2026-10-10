import type { Ref } from 'react';
import { ScrollView, View } from 'react-native';
import { useRouter, usePathname, type Href } from 'expo-router';
import { Txt } from '../primitives/Txt';
import { Press } from '../primitives/Pressable';
import { Icon } from '../Icon';
import { Brand, Wordmark } from '../Brand';
import { useTheme } from '@/lib/theme';
import { t } from '@/i18n';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { FEATURES, GROUP_LABEL, GROUP_ORDER, currentFeatureKey, type Feature } from '@/navigation/features';

type ViewRef = Ref<View>;

// Sheet/Menu (prototype/parts/areas/shell-sheets.html `sh-menu`): the side menu's content, mark + wordmark, then the
// groups of src/navigation/features.ts as plain headings (not pressable, no chevron, no count) with their rows, all
// always visible. NavDrawer draws it in the start-edge panel. Choosing a row navigates, then closes; the current
// screen's row (selected) only closes. `focusRowRef` holds the current screen's row, else the first row; NavDrawer focuses it.
export function Menu({ onClose, focusRowRef, onNavigate }: { onClose?: () => void; focusRowRef?: ViewRef; onNavigate?: () => void }) {
  const lang = useSession((s) => s.lang);
  const router = useRouter();
  const current = currentFeatureKey(usePathname());
  const closeSheet = useOverlay((s) => s.closeSheet);
  const focusKey = current ?? FEATURES[0].key;
  const close = onClose ?? closeSheet;
  const choose = (f: Feature) => {
    if (f.key !== current) {
      onNavigate?.();
      router.navigate(f.route as Href);
    }
    close();
  };
  return (
    <View style={{ flex: 1 }}>
      {/* .drawer-head: the 30 px mark and the wordmark (21/24 display). */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 4, paddingHorizontal: 12, paddingBottom: 8 }}>
        <Brand size={30} />
        <Wordmark>{t('kompas', lang)}</Wordmark>
      </View>
      <ScrollView style={{ flex: 1 }} accessibilityLabel={t('pages', lang)} showsVerticalScrollIndicator={false}>
        {GROUP_ORDER.map((g) => (
          <View key={g}>
            <GroupTitle group={g} label={t(GROUP_LABEL[g], lang)} />
            {FEATURES.filter((f) => f.group === g).map((f) => (
              <DrawerRow key={f.key} feature={f} label={t(f.labelId, lang)} selected={f.key === current} onPress={() => choose(f)} rowRef={f.key === focusKey ? focusRowRef : undefined} />
            ))}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

// .drawer-group-title: a heading, 48 px high with the 13/18 semibold ink-2 title sitting low (12 px above, 4 below).
function GroupTitle({ group, label }: { group: string; label: string }) {
  const { color } = useTheme();
  return (
    <View testID={`drawer-group-${group}`} accessibilityRole="header" style={{ height: 48, justifyContent: 'flex-end', paddingTop: 12, paddingBottom: 4, paddingHorizontal: 12 }}>
      <Txt style="kicker" weight="600" color={color['ink-2']} numberOfLines={1}>{label}</Txt>
    </View>
  );
}

// .drawer-row: 48 px, icon + label, radius.button; the current screen's row brand-soft with brand text and icon.
function DrawerRow({ feature, label, selected, onPress, rowRef }: { feature: Feature; label: string; selected: boolean; onPress: () => void; rowRef?: ViewRef }) {
  const { color, radius } = useTheme();
  const ink = selected ? color.brand : color.ink;
  return (
    <Press
      ref={rowRef}
      testID={`drawer-row-${feature.key}`}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 14, height: 48, paddingHorizontal: 12, borderRadius: radius.button, backgroundColor: selected ? color['brand-soft'] : undefined }}
    >
      <Icon name={feature.icon} color={selected ? color.brand : color['ink-2']} />
      <Txt style="section" weight={selected ? '600' : '500'} color={ink} numberOfLines={1} textStyle={{ flex: 1 }}>{label}</Txt>
    </Press>
  );
}
