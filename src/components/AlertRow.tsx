import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Icon } from './Icon';
import { Button } from './Button';
import { useTheme, statusColor } from '@/lib/theme';

/** `quiet`: a link in the row and not its answer (what takes back what the app did by itself). */
export interface AlertRowAction { label: string; onPress: () => void; testID?: string; quiet?: boolean }

// actions (Task 8b, 1-head.html `.alert .actions`): a question alert answers in the row — the first action primary,
// the rest text buttons, ConfirmCard's small size, under the text. Such a row is not a button itself; with only a quiet
// action its text is one.
export function AlertRow({ title, sub, time, tone = 'default', read, onPress, onLongPress, actions }: {
  title: string;
  sub: string;
  time: string;
  tone?: 'default' | 'warn' | 'critical';
  read?: boolean;
  onPress?: () => void;
  onLongPress?: () => void; // Inbox: "Dempen 24 uur" (§5.22)
  actions?: AlertRowAction[];
}) {
  const { color } = useTheme();
  const quiet = !!actions?.length && actions.every((a) => a.quiet);
  const said = (
    <>
      <Txt weight={read ? '400' : '500'} color={read ? color['ink-2'] : color.ink}>{title}</Txt>
      <Txt style="meta" color={color['ink-2']}>{sub}</Txt>
    </>
  );
  const toneColor = tone === 'warn' ? statusColor('tight') : tone === 'critical' ? statusColor('over') : { fg: color.brand, bg: color['brand-soft'] };
  const dotFg = read ? color['ink-3'] : toneColor.fg;
  const dotBg = read ? color.paper : toneColor.bg;
  const body = (
    <View style={{ flexDirection: 'row', gap: 12, paddingVertical: 12, width: '100%', alignItems: 'flex-start' }}>
      <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: dotBg, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="bell" color={dotFg} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        {quiet && onPress ? <Press onPress={onPress} onLongPress={onLongPress}>{said}</Press> : said}
        {actions && actions.length > 0 && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 12, alignItems: 'center' }}>
            {actions.map((a, i) => <Button key={a.label} testID={a.testID} label={a.label} variant={i === 0 && !a.quiet ? 'primary' : 'text'} padding={a.quiet ? 0 : undefined} small onPress={a.onPress} />)}
          </View>
        )}
      </View>
      {/* prototype/parts/1-head.html:267 `.alert .time{font-size:13px;padding-top:2px}` has no line-height
          of its own, so it inherits `.phone`'s 24px base (a length, not a scaling multiplier) — fix-round-1. */}
      <Txt style="small" color={color['ink-3']} textStyle={{ fontSize: 13, lineHeight: 24, paddingTop: 2 }}>{time}</Txt>
    </View>
  );
  if (actions?.length) return onLongPress && !quiet ? <Press onLongPress={onLongPress}>{body}</Press> : body;
  return onPress || onLongPress ? <Press onPress={onPress} onLongPress={onLongPress}>{body}</Press> : body;
}
