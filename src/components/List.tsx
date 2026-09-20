import { Children } from 'react';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Card } from './Card';
import { useTheme } from '@/lib/theme';

export function List({ children, card }: { children: ReactNode; card?: boolean }) {
  const { color } = useTheme();
  const rows = Children.toArray(children);
  const body = (
    <View>
      {rows.map((child, i) => (
        // prototype/parts/1-head.html:64,217 `*{box-sizing:border-box}` + `.list > * + *{border-top:1px
        // solid ...}` — the border is drawn INTO each row's own declared height there (border-box), not
        // added on top of it. This wrapper has no height of its own (the row inside supplies it via
        // min-height), so its border-top adds a real extra pixel of flow height per row instead —
        // task-9 fix-round-4: over a dozen rows that alone drifted a whole screen by double digits.
        // `marginBottom:-1` cancels that extra pixel by pulling the *next* sibling back up, leaving this
        // row's own border+content rendering untouched (its last pixel is blank rule-colour space either
        // way, so the 1px overlap with the following row's border is invisible).
        <View key={i} style={i > 0 ? { borderTopWidth: 1, borderTopColor: color.rule, marginBottom: -1 } : undefined}>
          {child}
        </View>
      ))}
    </View>
  );
  return card ? <Card>{body}</Card> : body;
}
