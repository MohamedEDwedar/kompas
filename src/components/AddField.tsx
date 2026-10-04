import { Press } from './primitives/Pressable';
import { Txt } from './primitives/Txt';
import { Icon } from './Icon';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';

// prototype `label.input.search` with the plus ("Add an item", "Add a to-do"): a tappable field that opens the add sheet.
export function AddField({ label, onPress }: { label: string; onPress: () => void }) {
  const { color, shadow } = useTheme();
  return (
    <Press onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={[{ marginTop: 16, height: 48, borderRadius: 24, backgroundColor: color.sheet, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 10 }, boxShadow(shadow.card)]}>
      <Icon name="plus" color={color['ink-3']} />
      <Txt color={color['ink-3']} textStyle={{ fontSize: 16, marginStart: 3 }}>{label}</Txt>
    </Press>
  );
}
