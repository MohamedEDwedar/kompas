import { Press } from './primitives/Pressable';
import { Icon } from './Icon';
import { useTheme } from '@/lib/theme';

// The round tickbox of a list row (prototype `.tick`): a ring in `tint` (ink-3 when none), filled with a check when on.
export function Tick({ checked, label, onPress, disabled, tint, testID }: { checked: boolean; label: string; onPress: () => void; disabled?: boolean; tint?: string; testID?: string }) {
  const { color } = useTheme();
  const c = tint ?? color['ink-3'];
  return (
    <Press
      testID={testID} onPress={onPress} disabled={disabled} hitSlop={8} accessibilityRole="checkbox" accessibilityState={{ checked, disabled }} accessibilityLabel={label}
      style={{ width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: c, backgroundColor: checked ? c : 'transparent', alignItems: 'center', justifyContent: 'center' }}
    >
      {checked ? <Icon name="check" size={16} strokeWidth={3} color={color['on-brand']} /> : null}
    </Press>
  );
}
