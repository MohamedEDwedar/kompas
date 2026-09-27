import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Icon } from './Icon';
import { useTheme, statusColor } from '@/lib/theme';

export function AlertRow({ title, sub, time, tone = 'default', read, onPress, onLongPress }: {
  title: string;
  sub: string;
  time: string;
  tone?: 'default' | 'warn' | 'critical';
  read?: boolean;
  onPress?: () => void;
  onLongPress?: () => void; // Inbox: "Dempen 24 uur" (§5.22)
}) {
  const { color } = useTheme();
  const toneColor = tone === 'warn' ? statusColor('tight') : tone === 'critical' ? statusColor('over') : { fg: color.brand, bg: color['brand-soft'] };
  const dotFg = read ? color['ink-3'] : toneColor.fg;
  const dotBg = read ? color.paper : toneColor.bg;
  const body = (
    <View style={{ flexDirection: 'row', gap: 12, paddingVertical: 12, width: '100%', alignItems: 'flex-start' }}>
      <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: dotBg, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="bell" color={dotFg} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt weight={read ? '400' : '500'} color={read ? color['ink-2'] : color.ink}>{title}</Txt>
        <Txt style="meta" color={color['ink-2']}>{sub}</Txt>
      </View>
      {/* prototype/parts/1-head.html:267 `.alert .time{font-size:13px;padding-top:2px}` has no line-height
          of its own, so it inherits `.phone`'s 24px base (a length, not a scaling multiplier) — fix-round-1. */}
      <Txt style="small" color={color['ink-3']} textStyle={{ fontSize: 13, lineHeight: 24, paddingTop: 2 }}>{time}</Txt>
    </View>
  );
  return onPress || onLongPress ? <Press onPress={onPress} onLongPress={onLongPress}>{body}</Press> : body;
}
