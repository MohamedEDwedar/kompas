import { ActivityIndicator, View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Icon } from './Icon';
import { useTheme } from '@/lib/theme';

export type StepStatus = 'pending' | 'current' | 'done' | 'failed';
export interface StepItem { label: string; status: StepStatus }

// prototype/parts/1-head.html:394-396 `.steps`: a centred column, 12px gap. `.cur` gets a spinner (the
// platform ActivityIndicator, same choice as SyncStatus's `state === 'syncing'`, instead of porting the
// CSS keyframe animation) + 500-weight ink text; `.done` a fine check; a failed row (Screen/ScanFailed,
// prototype/parts/4b-extra-screens.html) an over × — neither class is in the shared CSS, both are
// `c-over`/inline on that one screen's markup, so `failed` is its own status here rather than reusing
// `.done`'s rule. Plain pending rows get no icon at all, only ink-3 text.
// `start`: the rows line up at the start edge (`.steps{align-items:flex-start}`, Screen/SharingConfirm) instead of the centre.
export function Steps({ items, start }: { items: StepItem[]; start?: boolean }) {
  const { color } = useTheme();
  return (
    <View style={{ gap: 12, alignItems: start ? 'flex-start' : 'center' }}>
      {items.map((item, i) => {
        const fg = item.status === 'done' ? color.fine : item.status === 'failed' ? color.over : item.status === 'current' ? color.ink : color['ink-3'];
        return (
          <View key={i} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            {item.status === 'current' && <ActivityIndicator size="small" color={color.brand} />}
            {item.status === 'done' && <Icon name="check" color={color.fine} />}
            {item.status === 'failed' && <Icon name="x" color={color.over} />}
            <Txt color={fg} weight={item.status === 'current' ? '500' : undefined}>{item.label}</Txt>
          </View>
        );
      })}
    </View>
  );
}
