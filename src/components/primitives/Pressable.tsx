import type { Ref } from 'react';
import { Pressable, type PressableProps, type View } from 'react-native';
export function Press({ style, children, ...rest }: PressableProps & { ref?: Ref<View> }) {
  return <Pressable {...rest} style={(s) => [typeof style === 'function' ? style(s) : style, s.pressed && { opacity: 0.6 }]}>{children}</Pressable>;
}
