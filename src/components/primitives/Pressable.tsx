import { Pressable, type PressableProps } from 'react-native';
export function Press({ style, children, ...rest }: PressableProps) {
  return <Pressable {...rest} style={(s) => [typeof style === 'function' ? style(s) : style, s.pressed && { opacity: 0.6 }]}>{children}</Pressable>;
}
