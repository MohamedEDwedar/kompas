import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Button } from './Button';
import { useTheme, statusColor } from '@/lib/theme';

export function Banner({ title, sub, tone = 'brand', actions }: { title: string; sub?: string; tone?: 'brand' | 'tight' | 'over'; actions: { label: string; onPress: () => void; muted?: boolean }[] }) {
  const { color, shadow } = useTheme();
  const [s1] = shadow.card;
  const borderColor = tone === 'brand' ? color.brand : statusColor(tone).fg;
  const bg = tone === 'over' ? statusColor('over').bg : color.sheet;
  return (
    <View
      style={{
        backgroundColor: bg,
        borderRadius: 14,
        paddingVertical: 12,
        paddingHorizontal: 14,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        marginTop: 12,
        borderStartWidth: 4,
        borderStartColor: borderColor,
        shadowColor: s1.color,
        shadowOffset: { width: s1.x, height: s1.y },
        shadowOpacity: 1,
        shadowRadius: s1.blur,
        elevation: 2,
      }}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt weight="500">{title}</Txt>
        {sub && <Txt style="small" color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 18 }}>{sub}</Txt>}
      </View>
      {actions.map((a) => (
        <Button key={a.label} label={a.label} variant="text" padding={0} color={a.muted ? color['ink-2'] : undefined} onPress={a.onPress} />
      ))}
    </View>
  );
}
