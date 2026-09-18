import { Platform, View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { useTheme } from '@/lib/theme';

export function Segmented({ options, value, onChange }: { options: string[]; value: number; onChange: (i: number) => void }) {
  const { color, radius, shadow } = useTheme();
  const [s1, s2] = shadow.card;
  const selectedShadow = Platform.OS === 'web'
    ? { boxShadow: `${s1.x}px ${s1.y}px ${s1.blur}px ${s1.spread}px ${s1.color}, ${s2.x}px ${s2.y}px ${s2.blur}px ${s2.spread}px ${s2.color}` }
    : { shadowColor: s1.color, shadowOffset: { width: s1.x, height: s1.y }, shadowOpacity: 1, shadowRadius: s1.blur, elevation: 2 };
  return (
    <View style={{ flexDirection: 'row', backgroundColor: color.paper, borderRadius: radius.button, padding: 3 }}>
      {options.map((opt, i) => {
        const selected = i === value;
        return (
          <Press key={opt} onPress={() => onChange(i)} style={{ flex: 1 }} accessibilityRole="button" accessibilityState={{ selected }}>
            <View style={[{ height: 36, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: selected ? color.sheet : 'transparent' }, selected && selectedShadow]}>
              <Txt weight={selected ? '600' : '400'} color={selected ? color.brand : color['ink-2']} textStyle={{ fontSize: 14, lineHeight: 20 }} numberOfLines={1}>{opt}</Txt>
            </View>
          </Press>
        );
      })}
    </View>
  );
}
