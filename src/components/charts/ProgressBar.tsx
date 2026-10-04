import { View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme, tint, mix } from '@/lib/theme';

// prototype/parts/1-head.html:371-372 .progress — track is a 15% tint of the fill colour (the
// prototype's own default is --cat-sparen, screens override that custom prop per use; here the
// caller passes `color` instead), fill is a 90deg (left-to-right) gradient into hero-2.
// `blend`: the fill ends in `blend` of its own colour and the rest hero-2 (`.list-card .progress i`, color-mix 60 %).
export function ProgressBar({ fraction, color, height = 10, blend }: { fraction: number; color?: string; height?: number; blend?: number }) {
  const { color: c, category } = useTheme();
  const fill = color ?? category.sparen;
  const pct = Math.max(0, Math.min(100, fraction * 100));
  return (
    <View style={{ height, borderRadius: height / 2, backgroundColor: tint(fill, 0.15), marginTop: 10, overflow: 'hidden' }}>
      <LinearGradient
        testID="progress-fill"
        colors={[fill, blend == null ? c['hero-2'] : mix(fill, c['hero-2'], blend)]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={{ width: `${pct}%`, height: '100%', borderRadius: height / 2 }}
      />
    </View>
  );
}
