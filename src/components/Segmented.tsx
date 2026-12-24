import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';

export function Segmented({ options, value, onChange }: { options: string[]; value: number; onChange: (i: number) => void }) {
  const { color, radius, shadow } = useTheme();
  const selectedShadow = boxShadow(shadow.card);
  return (
    <View style={{ flexDirection: 'row', backgroundColor: color.paper, borderRadius: radius.button, padding: 3 }}>
      {options.map((opt, i) => {
        const selected = i === value;
        return (
          <Press key={opt} onPress={() => onChange(i)} style={{ flex: 1 }} accessibilityRole="button" accessibilityState={{ selected }}>
            {/* prototype/parts/1-head.html:287 `.seg button{height:36px}` is a soft height, not a clip —
                a long label wraps and visually overflows
                below the pill into the 16px gap before the next element, same as `overflow:visible`'s
                default here (checked against the live prototype: each button's own box stays 36px tall,
                whiteSpace normal, overflow visible — task-11 finding). No numberOfLines/height clamp, so
                RN's own default (visible) overflow matches it. */}
            {/* collapsable={false}: see TabBar's pill. */}
            <View collapsable={false} style={[{ height: 36, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: selected ? color.sheet : 'transparent' }, selected && selectedShadow]}>
              <Txt weight={selected ? '600' : '400'} color={selected ? color.brand : color['ink-2']} textStyle={{ fontSize: 14, lineHeight: 20, textAlign: 'center' }}>{opt}</Txt>
            </View>
          </Press>
        );
      })}
    </View>
  );
}
