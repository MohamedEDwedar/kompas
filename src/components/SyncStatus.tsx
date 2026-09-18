import { View, ActivityIndicator } from 'react-native';
import { Txt } from './primitives/Txt';
import { useTheme } from '@/lib/theme';

// 'ok' and 'never' both keep the fine (green) dot per the prototype reference; 'syncing' shows a
// spinner instead of a dot.
const TONE: Record<'ok' | 'syncing' | 'stale' | 'error' | 'never', 'fine' | 'tight' | 'over' | null> = {
  ok: 'fine',
  never: 'fine',
  stale: 'tight',
  error: 'over',
  syncing: null,
};

export function SyncStatus({ state, text }: { state: 'ok' | 'syncing' | 'stale' | 'error' | 'never'; text: string }) {
  const { color } = useTheme();
  const tone = TONE[state];
  const fg = tone ? color[tone] : color['ink-2'];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      {state === 'syncing'
        ? <ActivityIndicator size="small" color={color.brand} /> // ponytail: platform spinner instead of hand-rolled CSS keyframe animation
        : <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: fg }} />}
      <Txt style="meta" color={fg}>{text}</Txt>
    </View>
  );
}
