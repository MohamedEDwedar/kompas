import type { ReactNode } from 'react';
import { TextInput, View } from 'react-native';
import { Icon } from './Icon';
import { useFocusRing } from './primitives/focusRing';
import { useTheme, fontFamily } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';
import { useSession } from '@/state/session';

export function SearchField({ value, placeholder, onChange, trailing, autoFocus, label, onSubmit, maxLength }: { value: string; placeholder: string; onChange: (v: string) => void; trailing?: ReactNode; autoFocus?: boolean; label?: string; onSubmit?: () => void; maxLength?: number }) {
  const lang = useSession((s) => s.lang);
  const { color, shadow } = useTheme();
  const { ring, inputStyle, focusProps } = useFocusRing();
  return (
    <View testID="search-field" style={[{ height: 48, borderRadius: 24, backgroundColor: color.sheet, borderWidth: 1, borderColor: 'transparent', paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 10 }, boxShadow(shadow.card), ring]}>
      <Icon name="search" color={color['ink-3']} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        autoFocus={autoFocus}
        maxLength={maxLength}
        {...(onSubmit ? { onSubmitEditing: onSubmit, returnKeyType: 'done' as const } : {})}
        accessibilityLabel={label}
        placeholderTextColor={color['ink-3']}
        {...focusProps}
        style={[inputStyle, { flex: 1, minWidth: 0, fontSize: 16, color: color.ink, fontFamily: fontFamily(lang, '400') }]}
      />
      {trailing}
    </View>
  );
}
