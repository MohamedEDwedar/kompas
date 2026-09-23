import { View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Txt } from '../primitives/Txt';
import { useTheme } from '@/lib/theme';

// prototype/parts/1-head.html:360-365 .bars12. The current bar is a top-to-bottom gradient from
// currentColor to currentColorEnd (the prototype's var(--cat-boodschappen) → var(--cat-boodschappen-deep));
// without an end colour it is a flat currentColor bar.
export function CycleBars({ values, max, currentIndex, currentColor, currentColorEnd, median, reference }: { values: number[]; max: number; currentIndex: number; currentColor: string; currentColorEnd?: string; median?: number; reference?: { value: number; label: string } }) {
  const { color: c } = useTheme();
  return (
    <View style={{ height: 130, marginTop: 28, borderBottomWidth: 1, borderBottomColor: c.rule, flexDirection: 'row', alignItems: 'flex-end', gap: 5 }}>
      {values.map((v, i) => {
        const isCur = i === currentIndex;
        return (
          <LinearGradient
            key={i}
            testID="cycle-bar"
            colors={isCur ? [currentColor, currentColorEnd ?? currentColor] : [c['hero-2'], c['brand-deep']]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={{ flex: 1, height: `${(v / max) * 100}%`, opacity: isCur ? 1 : 0.55, borderTopLeftRadius: 4, borderTopRightRadius: 4 }}
          />
        );
      })}
      {median !== undefined && (
        <View testID="cycle-median" style={{ position: 'absolute', left: 0, right: 0, bottom: `${(median / max) * 100}%`, borderTopWidth: 2, borderTopColor: c.brand }} />
      )}
      {reference && (
        <View testID="cycle-reference" style={{ position: 'absolute', left: 0, right: 0, bottom: `${(reference.value / max) * 100}%`, borderTopWidth: 2, borderStyle: 'dashed', borderTopColor: c.tight }}>
          <View style={{ position: 'absolute', insetInlineEnd: 0, top: -20, backgroundColor: c['tight-bg'], paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6 }}>
            <Txt style="small" weight="500" color={c.tight} textStyle={{ fontSize: 12, lineHeight: 16 }}>{reference.label}</Txt>
          </View>
        </View>
      )}
    </View>
  );
}
