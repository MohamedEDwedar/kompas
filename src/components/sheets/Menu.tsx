import { useEffect, useRef, useState, type Ref } from 'react';
import { Animated, Easing, ScrollView, View, Platform } from 'react-native';
import { useRouter, usePathname, type Href } from 'expo-router';
import { Txt } from '../primitives/Txt';
import { Press } from '../primitives/Pressable';
import { Icon, ICON_SM } from '../Icon';
import { Brand } from '../Brand';
import { Wordmark } from '../BrandBar';
import { useTheme } from '@/lib/theme';
import { useDur } from '@/lib/motion';
import { dirOf, t } from '@/i18n';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useOpenTaskCount } from '@/hooks/useTasks';
import { useUnreadAlertCount } from '@/hooks/useUnreadAlertCount';
import { useDrawerGroups } from '@/hooks/useDrawerGroups';
import { FEATURES, SETTINGS_FEATURE, GROUP_LABEL, GROUP_ORDER, currentFeatureKey, groupOf, type Feature, type FeatureGroup } from '@/navigation/features';
import { formatCount } from '@/lib/money';

type ViewRef = Ref<View>;
type Counts = Record<NonNullable<Feature['badge']>, number>;

// Sheet/Menu (prototype/parts/5b-extra-sheets.html `sh-menu`): the side navigation's content — mark + wordmark,
// the groups of src/navigation/features.ts (categories per purpose, each collapsible), the Instellingen footer row.
// NavDrawer draws it in the start-edge panel. Choosing a row navigates, then closes; the current screen's row only
// closes. A group title toggles its group and saves the choice (useDrawerGroups); the current screen's group opens
// on every opening without being saved, from the first frame (while the saved groups load too); a collapsed group
// shows the sum of its rows' counts. Planned rows are hidden. `onReady` fires once, after the first render in which
// the saved groups are known, so `firstRowRef` then holds a row that stays (NavDrawer focuses it).
export function Menu({ onClose, firstRowRef, onNavigate, onReady }: { onClose?: () => void; firstRowRef?: ViewRef; onNavigate?: () => void; onReady?: () => void }) {
  const { color } = useTheme();
  const lang = useSession((s) => s.lang);
  const router = useRouter();
  const pathname = usePathname();
  const current = currentFeatureKey(pathname);
  const currentGroup = groupOf(pathname);
  const closeSheet = useOverlay((s) => s.closeSheet);
  const counts: Counts = { openTasks: useOpenTaskCount(), unreadAlerts: useUnreadAlertCount() };
  const { saved, ready, save } = useDrawerGroups();
  const announced = useRef(false);
  useEffect(() => {
    if (!ready || announced.current) return;
    announced.current = true;
    onReady?.();
  }, [ready, onReady]);
  // This opening's toggles; until the first one, the saved groups plus the current screen's.
  const [chosen, setChosen] = useState<FeatureGroup[] | null>(null);
  const open = chosen ?? (currentGroup && !saved.includes(currentGroup) ? [...saved, currentGroup] : saved);
  const toggle = (g: FeatureGroup) => {
    const expand = !open.includes(g);
    setChosen(GROUP_ORDER.filter((x) => (x === g ? expand : open.includes(x))));
    // Only the tapped group changes in the saved choice: the current screen's group, opened for this visit, stays as saved.
    save(GROUP_ORDER.filter((x) => (x === g ? expand : saved.includes(x))));
  };
  const close = onClose ?? closeSheet;
  const choose = (f: Feature) => {
    if (f.key !== current) {
      onNavigate?.();
      router.navigate(f.route as Href);
    }
    close();
  };
  const rowsOf = (g: FeatureGroup) => FEATURES.filter((f) => f.group === g && !f.planned);
  // A screen reader lands on the first row shown (the footer's when every group is closed).
  const firstKey = GROUP_ORDER.filter((g) => open.includes(g)).flatMap(rowsOf)[0]?.key ?? SETTINGS_FEATURE.key;
  const row = (f: Feature) => (
    <DrawerRow key={f.key} feature={f} label={t(f.labelId, lang)} selected={f.key === current} count={f.badge ? counts[f.badge] : undefined} onPress={() => choose(f)} rowRef={f.key === firstKey ? firstRowRef : undefined} />
  );
  return (
    <View style={{ flex: 1 }}>
      {/* .drawer-head: the 30 px mark and the wordmark (21/24 display), like BrandBar. */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 4, paddingHorizontal: 12, paddingBottom: 8 }}>
        <Brand size={30} />
        <Wordmark>{t('kompas', lang)}</Wordmark>
      </View>
      <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
        {GROUP_ORDER.map((g) => {
          const rows = rowsOf(g);
          const expanded = open.includes(g);
          const sum = rows.reduce((n, f) => n + (f.badge ? counts[f.badge] : 0), 0);
          return (
            <View key={g}>
              <GroupTitle group={g} label={t(GROUP_LABEL[g], lang)} expanded={expanded} count={sum} rtl={dirOf(lang) === 'rtl'} onPress={() => toggle(g)} />
              {expanded && rows.map(row)}
            </View>
          );
        })}
      </ScrollView>
      <View style={{ borderTopWidth: 1, borderTopColor: color.rule, paddingTop: 8, marginTop: 8 }}>{row(SETTINGS_FEATURE)}</View>
    </View>
  );
}

// CSS's default `transition-timing-function: ease` (the .chev transition names none).
const CSS_EASE = Easing.bezier(0.25, 0.1, 0.25, 1);

// .drawer-group-title: a 48 px button, the 13/18 semibold ink-2 title sitting low (12 px above, 4 below); a 16 px
// ink-3 chevron at the end, toward the inline end while closed (mirrored in Arabic) and a quarter turn down while
// open, turning over dur.row (`.chev{transition:transform var(--dur-row)}`; instant with reduced motion, where
// useDur is 0); while closed, the sum of the group's counts as the rows' brand pill before the chevron.
function GroupTitle({ group, label, expanded, count, rtl, onPress }: { group: FeatureGroup; label: string; expanded: boolean; count: number; rtl: boolean; onPress: () => void }) {
  const { color, radius } = useTheme();
  const duration = useDur('row');
  const target = expanded ? 1 : 0;
  const quarter = useRef(new Animated.Value(target)).current;
  // Animate only a real change: a mount already sits at its target.
  const shown = useRef(target);
  useEffect(() => {
    if (shown.current === target) return;
    shown.current = target;
    if (!duration) {
      quarter.setValue(target);
      return;
    }
    // Performance A: a transform, so the native driver turns it off the JS thread (web has none: the JS driver there).
    const anim = Animated.timing(quarter, { toValue: target, duration, easing: CSS_EASE, useNativeDriver: Platform.OS !== 'web' });
    anim.start();
    return () => anim.stop();
  }, [quarter, target, duration]);
  const rotate = quarter.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '90deg'] });
  const turn = [...(rtl ? [{ scaleX: -1 }] : []), { rotate }];
  return (
    <Press
      testID={`drawer-group-${group}`}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 48, paddingTop: 12, paddingBottom: 4, paddingHorizontal: 12, borderRadius: radius.button }}
    >
      <Txt style="kicker" weight="600" color={color['ink-2']} numberOfLines={1} textStyle={{ flex: 1 }}>{label}</Txt>
      {!expanded && count > 0 && <CountPill testID={`drawer-group-badge-${group}`} count={count} />}
      <Animated.View testID={`drawer-group-chev-${group}`} style={{ transform: turn }}>
        <Icon name="chev-r" size={ICON_SM} color={color['ink-3']} />
      </Animated.View>
    </Press>
  );
}

// .badge: a brand pill (--size-badge high, fully rounded) with on-brand `small` 600 digits centred on its height.
function CountPill({ testID, count }: { testID: string; count: number }) {
  const { color, size } = useTheme();
  return (
    <View testID={testID} style={{ minWidth: size.badge, height: size.badge, paddingHorizontal: size['badge-inset'], borderRadius: size.badge / 2, backgroundColor: color.brand, alignItems: 'center', justifyContent: 'center' }}>
      <Txt style="small" weight="600" color={color['on-brand']} numeric textStyle={{ lineHeight: size.badge }}>{formatCount(count, { lang: useSession.getState().lang })}</Txt>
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
      {typeof count === 'number' && count > 0 && <CountPill testID={`drawer-badge-${feature.key}`} count={count} />}
    </Press>
  );
}
