import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { useTheme, statusColor } from '@/lib/theme';

const GLYPH = { up: '↑', down: '↓', flat: '→' } as const;

// prototype/parts/1-head.html:372-373 `.arrow`/`.arrow.up/.down/.flat`. `dir` prints the glyph; `tone`
// (defaults to `dir`) colours it — they can disagree (7-js.html:169 `h.arrow==='→'?'flat':'up'`:
// Discretionair's ↓ glyph still gets the green "up" tone, task-5-fix1.md ruling R4/task-10 brief).
export function Arrow({ dir, tone = dir }: { dir: 'up' | 'down' | 'flat'; tone?: 'up' | 'down' | 'flat' }) {
  const { color } = useTheme();
  const { fg, bg } = tone === 'up' ? statusColor('fine') : tone === 'down' ? statusColor('over') : { fg: color['ink-2'], bg: color.paper };
  return (
    <View style={{ width: 22, height: 22, borderRadius: 7, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', marginStart: 4 }}>
      <Txt weight="600" color={fg} textStyle={{ fontSize: 13, lineHeight: 16 }}>{GLYPH[dir]}</Txt>
    </View>
  );
}
