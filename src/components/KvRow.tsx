import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { useTheme } from '@/lib/theme';

// prototype/parts/1-head.html:181-182 `.kv`/`.kv .k`/`.kv .k b`. Reused as-is by Stage D3's settings
// screens (task-2 brief) — keep the interface exactly as specced.
export function KvRow({ k, v, minHeight = 32, onPress, bold }: { k: ReactNode; v: ReactNode; minHeight?: number; onPress?: () => void; bold?: string }) {
  const { color } = useTheme();
  const body = (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, minHeight }}>
      <Txt style="meta" color={color['ink-2']} textStyle={{ flexShrink: 1 }}>
        {bold != null && <Txt weight="400" color={color.ink} textStyle={{ fontSize: 16, lineHeight: 20 }}>{bold}{k != null ? ' ' : null}</Txt>}
        {k}
      </Txt>
      {v}
    </View>
  );
  return onPress ? <Press onPress={onPress} style={{ width: '100%' }}>{body}</Press> : body;
}
