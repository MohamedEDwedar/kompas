import { useState } from 'react';
import type { TextStyle, ViewStyle } from 'react-native';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';

// prototype/parts/1-head.html:277 `.input:focus-within` and :283 `.amount-input:focus-within`: the row's
// border turns brand and a 3px brand-soft ring appears while its input has focus. RN has no
// `:focus-within`, so the input reports focus/blur and the row reads `ring`.
export function useFocusRing() {
  const { color } = useTheme();
  const [focused, setFocused] = useState(false);
  const ring: ViewStyle | null = focused
    ? { borderColor: color.brand, ...boxShadow([{ x: 0, y: 0, blur: 0, spread: 3, color: color['brand-soft'] }]) }
    : null;
  return { ring, inputStyle: INPUT_BASE, focusProps: { onFocus: () => setFocused(true), onBlur: () => setFocused(false) } };
}

// The input inside such a row: the prototype's `.input input{outline:0}` / `.amount-input input{outline:0}`, and its text centred
// in the 48px box (`.input{align-items:center}`): no vertical padding (Android adds its own) and centred glyphs. A multiline
// input overrides `textAlignVertical` to 'top'.
// On web, Chrome's default `outline:auto` ignores a zero width, so the style is named too (RN's type has no
// 'none'); a no-op on native.
const INPUT_BASE: TextStyle = { outlineStyle: 'solid', outlineWidth: 0, paddingVertical: 0, textAlignVertical: 'center' };
