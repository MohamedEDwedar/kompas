import { Children } from 'react';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Card } from './Card';
import { useTheme } from '@/lib/theme';

export function List({ children, card, autoHeight }: { children: ReactNode; card?: boolean; autoHeight?: boolean }) {
  const { color } = useTheme();
  const rows = Children.toArray(children);
  const body = (
    <View>
      {rows.map((child, i) => (
        // prototype/parts/1-head.html:64,217 `*{box-sizing:border-box}` + `.list > * + *{border-top:1px
        // solid ...}`. For a row with an explicit min-height (ListRow/TransactionRow, `.row{min-height:56px}`
        // — the default, `autoHeight` unset) that border is drawn INTO the declared height there
        // (border-box shrinks the content box, not the border box), but this wrapper has no height of its
        // own (the row inside supplies it via min-height), so its border-top would add a real extra pixel
        // of flow height per row instead — task-9 fix-round-4: over a dozen rows that alone drifted a
        // whole screen by double digits. `marginBottom:-1` cancels that extra pixel by pulling the *next*
        // sibling back up, leaving this row's own border+content rendering untouched.
        //
        // A row with NO explicit height (AlertRow, `.alert{padding:12px 0}` — `autoHeight`), has nothing
        // for border-box to shrink: in the prototype, each border-top there genuinely ADDS 1px of flow
        // height on top of the row's own content, same as it would for any auto-height block. Cancelling
        // that with marginBottom:-1 here would make rows 1px SHORTER than the prototype instead of
        // matching it — task-11 fix-round-1: Inbox's read/unread split rows measured 1px short each,
        // verified against the prototype's own rendered row heights ([92,69,89] vs this component's old
        // unconditional [92,68,88]).
        <View key={i} style={i > 0 ? { borderTopWidth: 1, borderTopColor: color.rule, ...(autoHeight ? null : { marginBottom: -1 }) } : undefined}>
          {child}
        </View>
      ))}
    </View>
  );
  return card ? <Card>{body}</Card> : body;
}
