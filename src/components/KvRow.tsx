import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { useTheme } from '@/lib/theme';

// prototype/parts/1-head.html:181-182 `.kv`/`.kv .k`/`.kv .k b`. Reused as-is by Stage D3's settings
// screens (task-2 brief) — keep the interface exactly as specced.
// `metaLabel`: the label is a `.t-meta` of the frame, not a `.k`.
export function KvRow({ k, v, minHeight = 32, onPress, bold, metaLabel }: { k: ReactNode; v: ReactNode; minHeight?: number; onPress?: () => void; bold?: string; metaLabel?: boolean }) {
  const { color, text } = useTheme();
  // `.kv .k` sets only the size and the colour: the line is the body's, so a row with a meta text or a chip as its value stands on the label's baseline.
  const lineHeight = bold == null && !metaLabel ? text.body.lineHeight : text.meta.lineHeight;
  const body = (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, minHeight }}>
      <Txt style="meta" color={color['ink-2']} textStyle={{ flexShrink: 1, lineHeight }}>
        {bold != null && <Txt weight="400" color={color.ink} textStyle={{ fontSize: 16, lineHeight }}>{bold}{k != null ? ' ' : null}</Txt>}
        {k}
      </Txt>
      {v}
    </View>
  );
  const slop = Math.max(0, (48 - minHeight) / 2); // the 48 px target, as the chips reach it
  return onPress ? <Press onPress={onPress} hitSlop={{ top: slop, bottom: slop }} style={{ width: '100%' }}>{body}</Press> : body;
}
