import type { ReactNode } from 'react';
import { TextInput, View } from 'react-native';
import { Icon } from './Icon';
import { useFocusRing } from './primitives/focusRing';
import { useTheme, fontFamily } from '@/lib/theme';
import { useSession } from '@/state/session';

export function SearchField({ value, placeholder, onChange, trailing }: { value: string; placeholder: string; onChange: (v: string) => void; trailing?: ReactNode }) {
  const lang = useSession((s) => s.lang);
  const { color, radius } = useTheme();
  const { ring, focusProps } = useFocusRing();
  return (
    <View testID="search-field" style={[{ height: 48, borderRadius: radius.input, backgroundColor: color.sheet, borderWidth: 1, borderColor: color.rule, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 10 }, ring]}>
      <Icon name="search" color={color['ink-3']} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={color['ink-3']}
        {...focusProps}
        style={{ outlineStyle: 'solid', outlineWidth: 0, flex: 1, minWidth: 0, fontSize: 16, color: color.ink, fontFamily: fontFamily(lang, '400') }}
      />
      {trailing}
    </View>
  );
}
