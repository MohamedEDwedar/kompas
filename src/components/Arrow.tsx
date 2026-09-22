import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { useTheme, statusColor } from '@/lib/theme';

const GLYPH = { up: '↑', down: '↓', flat: '→' } as const;

// prototype/parts/1-head.html:372-373 `.arrow`/`.arrow.up/.down/.flat`.
export function Arrow({ dir }: { dir: 'up' | 'down' | 'flat' }) {
  const { color } = useTheme();
  const { fg, bg } = dir === 'up' ? statusColor('fine') : dir === 'down' ? statusColor('over') : { fg: color['ink-2'], bg: color.paper };
  return (
    <View style={{ width: 22, height: 22, borderRadius: 7, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', marginStart: 4 }}>
      <Txt weight="600" color={fg} textStyle={{ fontSize: 13, lineHeight: 16 }}>{GLYPH[dir]}</Txt>
    </View>
  );
}
