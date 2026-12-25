import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Button } from './Button';
import { Icon } from './Icon';
import type { IconName } from './icons.gen';
import { largeText } from '@/lib/largeText';
import { useTheme, statusColor } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';

// `onSky`: `.screen.sky .banner{margin-top:8px}` (kompas-ui-spec.md §4 Sky).
// `icon`: a leading glyph in ink-2 (`.banner svg.i.ink-2`, Screen/Lists' renewal note).
// At large text the actions go under the words: beside "Sleutel toevoegen" at 200 % those had room for five letters a line.
export function Banner({ title, sub, tone = 'brand', actions, onSky, icon }: { title: string; sub?: string; tone?: 'brand' | 'tight' | 'over'; actions: { label: string; onPress: () => void; muted?: boolean }[]; onSky?: boolean; icon?: IconName }) {
  const { color, shadow } = useTheme();
  const borderColor = tone === 'brand' ? color.brand : statusColor(tone).fg;
  const bg = tone === 'over' ? statusColor('over').bg : color.sheet;
  const below = actions.length > 0 && largeText();
  return (
    <View
      testID="banner"
      style={{
        backgroundColor: bg,
        borderRadius: 14,
        paddingVertical: 12,
        paddingHorizontal: 14,
        flexDirection: below ? 'column' : 'row',
        alignItems: below ? 'flex-start' : 'center',
        gap: below ? 4 : 12,
        marginTop: onSky ? 8 : 12,
        borderStartWidth: 4,
        borderStartColor: borderColor,
        ...boxShadow(shadow.card.slice(0, 1)),
      }}
    >
      {icon && <Icon name={icon} color={color['ink-2']} />}
      <View style={below ? undefined : { flex: 1, minWidth: 0 }}>
        <Txt weight="500">{title}</Txt>
        {sub && <Txt style="small" color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 18 }}>{sub}</Txt>}
      </View>
      {actions.map((a) => (
        <Button key={a.label} label={a.label} variant="text" padding={0} color={a.muted ? color['ink-2'] : undefined} onPress={a.onPress} />
      ))}
    </View>
  );
}
