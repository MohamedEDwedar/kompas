import { LinearGradient } from 'expo-linear-gradient';
import { DialMark } from './Brand';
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
      <DialMark markSize={15} on={white} northStroke={tint(white, 0.85)} />
    </LinearGradient>
  );
}
