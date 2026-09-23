import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { useTheme } from '@/lib/theme';
import { color as palette } from '@theme';

// `sub` is `string | ReactNode` (loosened from `string`, review fix on task-7 5cc0607) so a caller can
// force it LTR — Telegram's "/check, /wish, /cash, /review" command list (same UBA leading-neutral bug
// as the bot handle, see StatusCard.tsx) needs `<LtrText>`. A plain string still renders through this
// component's own meta/ink-2 styling exactly as before; a ReactNode is rendered as-is, so the caller
// supplies its own matching text style (see Telegram.tsx).
// labelStyle: the label's text style — body by default; 'meta' where the prototype's `.toggle` wraps its
// label in `.t-meta` (5-sheets.html:111, CategoryPicker's sticky "Ook toepassen op …").
export function Switch({ value, onChange, label, sub, labelStyle = 'body' }: { value: boolean; onChange: (v: boolean) => void; label: string; sub?: ReactNode; labelStyle?: 'body' | 'meta' }) {
  const { color } = useTheme();
  const knob = palette.light['on-brand']; // prototype .switch::after is literally white in both themes
  return (
    <Press onPress={() => onChange(!value)} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, minHeight: 48, width: '100%' }} accessibilityRole="switch" accessibilityState={{ checked: value }} accessibilityLabel={label}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt style={labelStyle}>{label}</Txt>
        {sub && (typeof sub === 'string' ? <Txt style="meta" color={color['ink-2']}>{sub}</Txt> : sub)}
      </View>
      <View style={{ width: 44, height: 26, borderRadius: 13, backgroundColor: value ? color.brand : color.rule }}>
        <View style={{ position: 'absolute', top: 3, start: value ? 21 : 3, width: 20, height: 20, borderRadius: 10, backgroundColor: knob }} />
      </View>
    </Press>
  );
}
