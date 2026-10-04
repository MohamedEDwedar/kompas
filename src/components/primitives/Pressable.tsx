import type { Ref } from 'react';
import { Pressable, type PressableProps, type View } from 'react-native';
// Every pressable is announced as a button unless the caller says otherwise (link, switch, tab…).
export function Press({ style, children, ...rest }: PressableProps & { ref?: Ref<View> }) {
  return <Pressable accessibilityRole="button" {...rest} style={(s) => [typeof style === 'function' ? style(s) : style, s.pressed && { opacity: 0.6 }]}>{children}</Pressable>;
}
