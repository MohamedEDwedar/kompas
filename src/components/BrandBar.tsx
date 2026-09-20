import { View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Path } from 'react-native-svg';
import { Txt } from './primitives/Txt';
import { IconButton } from './IconButton';
import { Press } from './primitives/Pressable';
import type { IconName } from './icons.gen';
import { useTheme, tint } from '@/lib/theme';
import { color as palette } from '@theme';
import { t } from '@/i18n';
import { useSession } from '@/state/session';

// Every top-level tab screen gets this row above its own ScreenHeader (prototype/parts/7-js.html's
// "Brand in every header": a BrandBar carries the logo, wordmark and the header's icon cluster,
// moved out of the screen's own header row). Sub-screens (with a back button) get a small mark
// instead (`.brand-mini`) — out of scope here since Task 7 only covers Today's own header.
export function BrandBar({ icons }: { icons?: { name: IconName; onPress: () => void; count?: number; label: string }[] }) {
  const { color, space } = useTheme();
  const white = palette.light['on-brand']; // prototype mark is literally white in both themes, like HeroNumber's
  const set = useSession((s) => s.set);
  const demo = useSession((s) => s.demo);
  // Demo mode is reachable on web through `?demo=1`, and on a device through nothing at all: native
  // has no query string and `kompas://` deep links are swallowed by the dev-client launcher. Rather
  // than seed demo data unconditionally in dev — which would hide the real first-run empty state, a
  // screen that has to be testable on a device — a long press on the mark toggles it. __DEV__-gated,
  // so it cannot reach a release build, and it adds nothing visible, so the visual gate is untouched.
  // Not persisted: each launch starts on the real (empty) database, which is the honest default.
  const devToggleDemo = __DEV__ ? () => set({ demo: !demo }) : undefined;
  // hitSlop so the 30px mark is a comfortable long-press target on a device.
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 8, paddingHorizontal: space.screen }}>
      <Press onLongPress={devToggleDemo} disabled={!devToggleDemo} hitSlop={12}>
      <LinearGradient
        colors={[color['hero-1'], color['hero-2']]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        // prototype/parts/1-head.html:108 .mark-sm's box-shadow: offset 0/4, blur 10, colour at 28%
        // opacity — that colour is exactly color.hero-1 (theme/tokens.ts) tinted, so it's built with
        // the tint() helper rather than a literal per AGENTS.md's no-colour-literal rule
        // (shadow.card's own preset shadow didn't match this one).
        style={{ width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center', shadowColor: tint(color['hero-1'], 0.28), shadowOffset: { width: 0, height: 4 }, shadowOpacity: 1, shadowRadius: 10, elevation: 2 }}
      >
        <Svg width={19} height={19} viewBox="0 0 24 24">
          <Circle cx={12} cy={12} r={8.2} fill="none" stroke={white} strokeWidth={1.5} />
          <Path d="M12 1.8v2.6" stroke={tint(white, 0.85)} strokeWidth={2.2} strokeLinecap="round" />
          <Path d="M12 6.6 13.9 12 12 17.4 10.1 12Z" fill={white} />
        </Svg>
      </LinearGradient>
      </Press>
      <Txt weight="600" color={color.ink} textStyle={{ fontSize: 18, lineHeight: 24, letterSpacing: -0.36, flex: 1 }}>{t('kompas')}</Txt>
      {icons && icons.length > 0 && (
        <View style={{ flexDirection: 'row', gap: 4, marginEnd: -8 }}>
          {icons.map((ic) => <IconButton key={`${ic.name}-${ic.label}`} {...ic} />)}
        </View>
      )}
    </View>
  );
}
