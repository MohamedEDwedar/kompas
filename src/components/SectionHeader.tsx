import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { useTheme } from '@/lib/theme';

export function SectionHeader({ title, link, first, marginTop }: { title: string; link?: { label: string; onPress: () => void }; first?: boolean; marginTop?: number }) {
  const { color, space } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: marginTop ?? (first ? 8 : space.section), marginBottom: 10 }}>
      <Txt style="section">{title}</Txt>
      {link && (
        <Press onPress={link.onPress}>
          <Txt weight="500" color={color.brand} textStyle={{ fontSize: 14, lineHeight: 20 }}>{link.label}</Txt>
        </Press>
      )}
    </View>
  );
}
