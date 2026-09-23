import { View } from 'react-native';
import { Icon } from './Icon';
import { LtrText } from './primitives/LtrText';
import { useTheme } from '@/lib/theme';

// prototype/parts/2-shell.html:166-169 "Bankomschrijving" block: the raw bank description with a copy
// icon. The prototype's icon has no onclick at all (no toast, no dictionary string for it anywhere) —
// it's a decorative affordance, not a wired-up action, so this stays presentational rather than
// inventing a copy interaction/string the approved design doesn't have. Marked non-interactive for
// screen readers (a plain image, not an unlabelled button) rather than given a fabricated a11y label.
export function CopyBlock({ text }: { text: string }) {
  const { color, radius } = useTheme();
  return (
    <View style={{ backgroundColor: color.sheet, borderRadius: radius.input, padding: 12, paddingStart: 14, flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
      <LtrText style="meta" color={color['ink-2']} textStyle={{ flex: 1 }}>{text}</LtrText>
      <Icon name="copy" size={20} color={color['ink-2']} />
    </View>
  );
}
