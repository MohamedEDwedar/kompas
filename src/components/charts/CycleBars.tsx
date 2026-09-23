import { View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Txt } from '../primitives/Txt';
import { useTheme } from '@/lib/theme';

// prototype/parts/1-head.html:360-365 .bars12. Deviation (controller ruling, task-1-brief.md):
// the prototype's current-bar gradient ends on a dark-green hex literal (157A52, no #) that has
// no design token. Per the ruling both gradient stops use `currentColor` instead — DESIGN-TOKEN
// REQUEST: add a token for that darker green (e.g. cat-boodschappen-deep = 157A52) so a future
// task can restore the two-stop gradient.
export function CycleBars({ values, max, currentIndex, currentColor, median, reference }: { values: number[]; max: number; currentIndex: number; currentColor: string; median?: number; reference?: { value: number; label: string } }) {
  const { color: c } = useTheme();
  return (
    <View style={{ height: 130, marginTop: 28, borderBottomWidth: 1, borderBottomColor: c.rule, flexDirection: 'row', alignItems: 'flex-end', gap: 5 }}>
      {values.map((v, i) => {
        const isCur = i === currentIndex;
        return (
          <LinearGradient
            key={i}
            testID="cycle-bar"
            colors={isCur ? [currentColor, currentColor] : [c['hero-2'], c['brand-deep']]}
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
