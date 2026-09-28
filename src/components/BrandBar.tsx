import { View } from 'react-native';
import { Brand } from './Brand';
import { Txt } from './primitives/Txt';
import { IconButton } from './IconButton';
import { Press } from './primitives/Pressable';
import type { IconName } from './icons.gen';
import { useTheme } from '@/lib/theme';
import { t } from '@/i18n';
import { useSession } from '@/state/session';
import { color as palette } from '@theme';

// Every top-level tab screen gets this row above its own ScreenHeader (prototype/parts/7-js.html's
// "Brand in every header": a BrandBar carries the logo, wordmark and the header's icon cluster,
// moved out of the screen's own header row). Sub-screens (with a back button) get a small mark
// instead (`.brand-mini`) — out of scope here since Task 7 only covers Today's own header.
// `light`: on the Today sky (kompas-ui-spec.md §4 Sky) — white wordmark, glass icon buttons.
export function BrandBar({ icons, iconGap = 0, light }: { icons?: { name: IconName; onPress: () => void; count?: number; label: string }[]; iconGap?: number; light?: boolean }) {
  const { color, space } = useTheme();
  const white = palette.light['on-brand'];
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
        <Brand size={30} ring={light} />
      </Press>
      <Wordmark color={light ? white : color.ink} grow>{t('kompas')}</Wordmark>
      {/* 1-head.html:115 `.brandbar .h-icons{margin-inline-end:-8px}` only: the `gap:4px` and the
          buttons' `margin-inline-start:4px` are `.header .h-icons` rules (lines 101/103), which never
          match inside `.brandbar` (7-js.html:268-271 moves .h-icons there). What separates the buttons is
          the markup itself: the bell/chat pair 7-js.html builds has no whitespace (they touch, iconGap 0);
          Today's static three-button markup (2-shell.html:66-70) has a text space between buttons, 4px
          wide in every Today reference (iconGap 4). */}
      {icons && icons.length > 0 && (
        <View style={{ flexDirection: 'row', gap: iconGap, marginEnd: -8 }}>
          {icons.map((ic) => <IconButton key={`${ic.name}-${ic.label}`} {...ic} glass={light} />)}
        </View>
      )}
    </View>
  );
}

// 1-head.html `.wordmark{font:600 21px/24px var(--font-display);letter-spacing:-.01em}`: the brand name next to the
// mark, here and in the side navigation's head (`.drawer-head .wordmark{flex:none}`). The display face at a size
// between the `figure` and `title` type styles, so it is the one place those numbers are written.
export function Wordmark({ color, grow, children }: { color?: string; grow?: boolean; children: string }) {
  return <Txt style="title" color={color} textStyle={{ fontSize: 21, lineHeight: 24, letterSpacing: -0.21, flex: grow ? 1 : undefined }}>{children}</Txt>;
}
