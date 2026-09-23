import type { ViewStyle } from 'react-native';

// A theme shadow token (theme/tokens.ts's `shadow.*`) is an array of these CSS-box-shadow layers.
type ShadowLayer = { x: number; y: number; blur: number; spread: number; color: string };

// Cross-platform replacement for the deprecated shadowColor/shadowOffset/shadowOpacity/shadowRadius
// (+ elevation) combo. RN 0.86.3 (this app's installed version, well past the 0.76 floor where
// boxShadow shipped) types `boxShadow` as a plain ViewStyle prop — unlike shadowColor et al., which
// node_modules/react-native/Libraries/StyleSheet/StyleSheetTypes.d.ts declares only on
// `ShadowStyleIOS` (iOS-only) — so it renders on both platforms under the new architecture (SDK 57
// is new-arch only). react-native-web (0.21.2) accepts the same array-of-layers shape directly
// (preprocess.js's mapBoxShadow) and is what emits the "shadow* style props are deprecated" warning
// this migration removes.
export function boxShadow(layers: readonly ShadowLayer[]): Pick<ViewStyle, 'boxShadow'> {
  return {
    boxShadow: layers.map((l) => ({
      offsetX: l.x,
      offsetY: l.y,
      blurRadius: l.blur,
      spreadDistance: l.spread,
      color: l.color,
    })),
  };
}
