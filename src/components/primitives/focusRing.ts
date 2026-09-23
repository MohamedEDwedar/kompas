import { useState } from 'react';
import type { ViewStyle } from 'react-native';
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
  return { ring, focusProps: { onFocus: () => setFocused(true), onBlur: () => setFocused(false) } };
}
// Every input inside such a row also sets `outlineStyle: 'solid', outlineWidth: 0` — the prototype's
// `.input input{outline:0}` / `.amount-input input{outline:0}`; on web, Chrome's default `outline:auto`
// ignores a zero width, so the style has to be named too (RN's type has no 'none').
