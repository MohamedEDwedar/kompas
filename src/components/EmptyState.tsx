import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Button } from './Button';
import { Icon } from './Icon';
import type { IconName } from './icons.gen';
import { useTheme } from '@/lib/theme';

// 1-head.html:534 `.empty{padding:48px 16px}`; a screen whose whole body is the empty state (Transacties, Inbox,
// Te doen: `style="padding-top:96px"` in 4b/4c-extra-screens.html) sits twice as far down — `screen`.
const PAD = 48;
const SCREEN_TOP = 2 * PAD;

// `title` stands over the text (JoinAsk), `note` is one quiet line under the button (`p.t-meta.ink-2`, at most 280 wide).
export function EmptyState({ icon, title, text, note, action, screen, paddingTop, paddingBottom }: { icon: IconName; title?: string; text: string; note?: string; action?: { label: string; onPress: () => void; primary?: boolean }; screen?: boolean; paddingTop?: number; paddingBottom?: number }) {
  const { color } = useTheme();
  return (
    <View style={{ alignItems: 'center', gap: 12, paddingTop: paddingTop ?? (screen ? SCREEN_TOP : PAD), paddingBottom: paddingBottom ?? PAD, paddingHorizontal: 16 }}>
      <View style={{ width: 56, height: 56, padding: 16, borderRadius: 18, backgroundColor: color['brand-soft'], alignItems: 'center', justifyContent: 'center' }}>
        {/* 1-head.html:324 `.empty svg{width:56px;padding:16px}`: a 24px glyph inside the 56px box. */}
        <Icon name={icon} size={56 - 2 * 16} color={color.brand} />
      </View>
      {title ? <Txt style="title" textStyle={{ textAlign: 'center' }}>{title}</Txt> : null}
      <Txt style="body" textStyle={{ textAlign: 'center' }}>{text}</Txt>
      {action && <Button label={action.label} variant={action.primary ? 'primary' : 'secondary'} autoWidth onPress={action.onPress} style={{ minWidth: 200 }} />}
      {note ? <Txt style="meta" color={color['ink-2']} textStyle={{ maxWidth: 280, textAlign: 'center' }}>{note}</Txt> : null}
    </View>
  );
}
