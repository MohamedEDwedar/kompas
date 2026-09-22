import { View } from 'react-native';
import { useTheme, tint } from '@/lib/theme';

// TEMP stub — replaced by Task 1 at integration. Task 1 (Stage D2) builds the real ProgressBar
// (prototype/parts/1-head.html:377 `.progress`/`.progress i`, the gradient fill bar) in parallel
// with this task. This stub exists only so OnlineShare (this task) satisfies its `tsc --noEmit`
// gate before Task 1 lands; it renders a flat-colour fill at the given fraction, no gradient.
export function ProgressBar({ fraction, color, height = 10 }: { fraction: number; color?: string; height?: number }) {
  const { color: c } = useTheme();
  const fg = color ?? c.brand;
  return (
    <View style={{ height, borderRadius: height / 2, backgroundColor: tint(fg, 0.15), overflow: 'hidden' }}>
      <View style={{ width: `${Math.max(0, Math.min(100, fraction * 100))}%`, height: '100%', borderRadius: height / 2, backgroundColor: fg }} />
    </View>
  );
}
