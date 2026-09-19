import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Path } from 'react-native-svg';
import { useTheme, tint } from '@/lib/theme';
import { color as palette } from '@theme';

// prototype/parts/1-head.html:108,112-116 `.brand-mini .mark-sm`: every sub-screen header (back button,
// no BrandBar) gets this 24px mark at its trailing edge (kompas-ui-spec.md §2 "BrandBar" row —
// "Sub-screens get BrandMini (24 px mark)"), appended after any other header content
// (prototype/parts/7-js.html's "Brand in every header": `h.insertAdjacentHTML('beforeend', ...)`).
// No shadow (`.brand-mini .mark-sm{box-shadow:none}`), unlike BrandBar's 30px tile.
export function BrandMini() {
  const { color } = useTheme();
  const white = palette.light['on-brand'];
  return (
    <LinearGradient
      colors={[color['hero-1'], color['hero-2']]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{ width: 24, height: 24, borderRadius: 8, alignItems: 'center', justifyContent: 'center' }}
    >
      <Svg width={15} height={15} viewBox="0 0 24 24">
        <Circle cx={12} cy={12} r={8.2} fill="none" stroke={white} strokeWidth={1.5} />
        <Path d="M12 1.8v2.6" stroke={tint(white, 0.85)} strokeWidth={2.2} strokeLinecap="round" />
        <Path d="M12 6.6 13.9 12 12 17.4 10.1 12Z" fill={white} />
      </Svg>
    </LinearGradient>
  );
}
