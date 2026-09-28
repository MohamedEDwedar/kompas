import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { useTheme, categoryColor, tint, mix } from '@/lib/theme';
import { color as palette } from '@theme';
import { localizeText } from '@/i18n';
import { useSession } from '@/state/session';
export function initials(name: string): string {
  return name.replace(/[·,].*$/, '').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
}
// `neutral`: the colour with no category — `.avatar`'s own fallback is ink-2 (1-head.html:159), but
// txRow() passes `--c:var(--color-ink-3)` for an uncategorised transaction (7-js.html:100).
export function Avatar({ initials: text, categoryKey, income, neutral }: { initials: string; categoryKey?: string | null; income?: boolean; neutral?: string }) {
  const { color, size } = useTheme();
  const lang = useSession((s) => s.lang);
  const c = categoryKey ? categoryColor(categoryKey) : neutral ?? color['ink-2'];
  const fg = income ? palette.light['on-brand'] : mix(c, color.ink, 0.7); // prototype .avatar.income is always white
  const bg = income ? categoryColor('inkomen') : tint(c, 0.14);
  return (
    <View style={{ width: size.avatar, height: size.avatar, borderRadius: 14, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Txt style="small" weight="600" color={fg} textStyle={{ fontSize: 13, lineHeight: 13, letterSpacing: 0.26 }}>{localizeText(text, lang)}</Txt>
    </View>
  );
}
