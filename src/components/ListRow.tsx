import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { LtrText } from './primitives/LtrText';
import { Press } from './primitives/Pressable';
import { Icon } from './Icon';
import type { IconName } from './icons.gen';
import { Tile } from './Tile';
import { useTheme, statusColor } from '@/lib/theme';

export function ListRow({ title, sub, tile, value, valueTone = 'default', valueLtr, chevron, onPress, right }: {
  title: string;
  sub?: string;
  tile?: { icon: IconName; color: string };
  value?: string;
  valueTone?: 'default' | 'tight' | 'over';
  // Notifications' "Stille uren" row (22:00 – 07:00, prototype/parts/4-insights-settings.html:267)
  // forces the time range LTR the same way LtrText does elsewhere, independent of the app language.
  valueLtr?: boolean;
  chevron?: boolean;
  onPress?: () => void;
  right?: ReactNode;
}) {
  const { color, size } = useTheme();
  const valueColor = valueTone === 'default' ? color['ink-2'] : statusColor(valueTone).fg;
  const body = (
    // prototype/parts/1-head.html:218 `.row{min-height:var(--size-row);padding:8px 0}` — task-9
    // fix-round-4: without the vertical padding, a two-line title+sub (as receipt-detail's own
    // transaction row) fits under the 56px min-height and never reaches the real (padding-inclusive)
    // 64px the border-box row renders at.
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: size.row, paddingVertical: 8, width: '100%' }}>
      {tile && <Tile icon={tile.icon} color={tile.color} />}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt weight="500" numberOfLines={1}>{title}</Txt>
        {sub && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }} numberOfLines={1}>{sub}</Txt>}
      </View>
      {right ?? (
        <>
          {value && (valueLtr
            ? <LtrText style="small" color={valueColor} textStyle={{ fontSize: 13, lineHeight: 18, maxWidth: '48%' }} numberOfLines={1}>{value}</LtrText>
            : <Txt style="small" color={valueColor} textStyle={{ fontSize: 13, lineHeight: 18, maxWidth: '48%' }} numberOfLines={1}>{value}</Txt>)}
          {chevron && <Icon name="chev-r" size={20} color={color['ink-3']} />}
        </>
      )}
    </View>
  );
  return onPress ? <Press onPress={onPress}>{body}</Press> : body;
}
