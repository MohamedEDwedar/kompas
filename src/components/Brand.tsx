import { View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Path } from 'react-native-svg';
import { useTheme, tint } from '@/lib/theme';
import { Txt } from './primitives/Txt';
import { boxShadow } from '@/lib/shadow';
import { color as palette } from '@theme';

// The one Dial mark drawing: ring, hero-glow north tick, faint E/S/W ticks, needle — the single MARK
// template the prototype inserts into every header alike, at 24px, 30px and 72px
// (prototype/parts/7-js.html:257,260,264 `MARK`, and the same paths hand-authored at 72px in
// prototype/parts/4c-extra-screens.html:201's AboutLockup). `on` is always literal white —
// BrandMini's own comment: "the prototype mark is literally white in both themes" — so it's
// never `color['on-brand']` (dark theme's on-brand is near-black, meant for text on brand-soft chips,
// not this mark). Shared here so BrandMini/Brand render one implementation instead of three
// copies of the same five SVG nodes, at every size — the prototype's MARK is one template, not a
// size-conditional one, so this draws the same five nodes regardless of `markSize`.
function DialMark({ markSize, on, northStroke }: { markSize: number; on: string; northStroke: string }) {
  return (
    <Svg width={markSize} height={markSize} viewBox="0 0 24 24">
      <Circle cx={12} cy={12} r={8.2} fill="none" stroke={on} strokeWidth={1.5} />
      <Path d="M12 1.8v2.6" stroke={northStroke} strokeWidth={2.2} strokeLinecap="round" />
      <Path d="M22.2 12h-1.6M1.8 12h1.6M12 22.2v-1.6" stroke={on} strokeOpacity={0.55} strokeWidth={1.5} strokeLinecap="round" />
      <Path d="M12 6.6 13.9 12 12 17.4 10.1 12Z" fill={on} />
    </Svg>
  );
}

// 28 is the chat answer's mark (`.bubble.ai .mark-sm`, no shadow), 48 the empty chat's intro mark.
const RADIUS = { 24: 8, 28: 9, 30: 10, 48: 14, 72: 20 } as const;
const MARK = { 24: 15, 28: 17, 30: 19, 48: 28, 72: 44 } as const;

// Settings' general-purpose brand tile (task-1-brief.md's Brand): the gradient tile + Dial mark at
// the three sizes the prototype uses it — 24 (sub-screen `.brand-mini`), 30 (`.brandbar` tab-root
// mark) and 72 (AboutLockup). BrandMini renders this directly (controller ruling: one Dial
// mark everywhere) rather than duplicating the tile.
// `ring`: on the Today sky the tile trades its drop shadow for a 1.5 px white 55 % ring (`.screen.sky .mark-sm`).
export function Brand({ size = 30, shadow = true, ring }: { size?: 24 | 28 | 30 | 48 | 72; shadow?: boolean; ring?: boolean }) {
  const { color, shadow: sh } = useTheme();
  const on = palette.light['on-brand'];
  // prototype/parts/1-head.html:108 `.mark-sm`'s box-shadow (30px tile): 0 4px 10px at 28% of
  // hero-1 — not a preset shadow.* token (the old brand bar's comment: "shadow.card's own preset
  // shadow didn't match this one"), so it's built the same way here rather than reused from `sh`.
  // 24px never gets a shadow (`.brand-mini .mark-sm{box-shadow:none}`).
  const shadowStyle =
    ring ? boxShadow([{ x: 0, y: 0, blur: 0, spread: 1.5, color: tint(on, 0.55) }])
    : shadow && size === 72 ? boxShadow(sh.hero)
    : shadow && (size === 30 || size === 48) ? boxShadow([{ x: 0, y: 4, blur: 10, spread: 0, color: tint(color['hero-1'], 0.28) }])
    : undefined;
  return (
    <LinearGradient
      colors={[color['hero-1'], color['hero-2']]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[{ width: size, height: size, borderRadius: RADIUS[size], alignItems: 'center', justifyContent: 'center' }, shadowStyle]}
    >
      <View testID="brand-mark" style={[{ direction: 'ltr' }]}>
        <DialMark markSize={MARK[size]} on={on} northStroke={color['hero-glow']} />
      </View>
    </LinearGradient>
  );
}

// 1-head.html `.wordmark{font:600 21px/24px var(--font-display);letter-spacing:-.01em}`: the brand name next to the
// mark in the side navigation's head (`.drawer-head .wordmark{flex:none}`). The display face at a size between the
// `figure` and `title` type styles, so it is the one place those numbers are written.
export function Wordmark({ color, grow, children }: { color?: string; grow?: boolean; children: string }) {
  return <Txt style="title" color={color} textStyle={{ fontSize: 21, lineHeight: 24, letterSpacing: -0.21, flex: grow ? 1 : undefined }}>{children}</Txt>;
}
