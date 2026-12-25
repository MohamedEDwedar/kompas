import { useWindowDimensions, View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Button } from './Button';
import { Icon } from './Icon';
import type { IconName } from './icons.gen';
import { useTheme, statusColor } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';

// `onSky`: `.screen.sky .banner{margin-top:8px}` (kompas-ui-spec.md §4 Sky).
// `icon`: a leading glyph in ink-2 (`.banner svg.i.ink-2`, Screen/Lists' renewal note). `iconColor` where the frame draws it in ink.
export function Banner({ title, sub, tone = 'brand', actions, onSky, icon, iconColor, marginTop }: { title: string; sub?: string; tone?: 'brand' | 'tight' | 'over'; actions: { label: string; onPress: () => void; muted?: boolean }[]; onSky?: boolean; icon?: IconName; iconColor?: string; marginTop?: number }) {
  const { color, shadow } = useTheme();
  // At a large text size a button beside the text leaves it a letter or two per line: it goes under the text.
  const large = useWindowDimensions().fontScale >= 1.5;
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
        flexWrap: large ? 'wrap' : 'nowrap',
        marginTop: marginTop ?? (onSky ? 8 : 12),
        borderStartWidth: 4,
        borderStartColor: borderColor,
        ...boxShadow(shadow.card.slice(0, 1)),
      }}
    >
      {icon && <Icon name={icon} color={iconColor ?? color['ink-2']} />}
      <View style={large ? { flexGrow: 1, flexShrink: 1, flexBasis: 200 } : { flex: 1, minWidth: 0 }}>
        <Txt weight="500">{title}</Txt>
        {sub && <Txt style="small" color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 18 }}>{sub}</Txt>}
      </View>
      {actions.map((a) => (
        <Button key={a.label} label={a.label} variant="text" padding={0} color={a.muted ? color['ink-2'] : undefined} onPress={a.onPress} />
      ))}
    </View>
  );
}
