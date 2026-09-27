import { View, ActivityIndicator } from 'react-native';
import { Txt } from './primitives/Txt';
import { useTheme, tint } from '@/lib/theme';
import { color as palette } from '@theme';

// prototype/parts/1-head.html:325-327 — `.sync` text is ink-2 by default; only the `.tight`/`.over`
// modifier classes colour the TEXT too. The dot (`.sync::before`) is always coloured by state
// ('ok'/'never' stay fine-green); 'syncing' hides the dot for a spinner instead.
const DOT_TONE: Record<'ok' | 'syncing' | 'stale' | 'error' | 'never', 'fine' | 'tight' | 'over' | null> = {
  ok: 'fine',
  never: 'fine',
  stale: 'tight',
  error: 'over',
  syncing: null,
};
const TEXT_TONE: Partial<Record<'ok' | 'syncing' | 'stale' | 'error' | 'never', 'tight' | 'over'>> = {
  stale: 'tight',
  error: 'over',
};

// `light`: `.screen.sky .sync{color:rgba(255,255,255,.85)}` — on the Today sky the text is white 85 %; the dot keeps its tone.
export function SyncStatus({ state, text, light }: { state: 'ok' | 'syncing' | 'stale' | 'error' | 'never'; text: string; light?: boolean }) {
  const { color } = useTheme();
  const onSky = tint(palette.light['on-brand'], 0.85);
  const dotTone = DOT_TONE[state];
  const textTone = TEXT_TONE[state];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      {state === 'syncing'
        ? <ActivityIndicator size="small" color={light ? onSky : color.brand} /> // ponytail: platform spinner instead of hand-rolled CSS keyframe animation
        : <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dotTone ? color[dotTone] : color['ink-2'] }} />}
      <Txt style="meta" color={light ? onSky : textTone ? color[textTone] : color['ink-2']}>{text}</Txt>
    </View>
  );
}
