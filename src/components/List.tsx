import { Children, createContext, isValidElement } from 'react';
import type { ReactNode } from 'react';
import { View, type ViewStyle } from 'react-native';
import { Card } from './Card';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';

// Exact `.list > * + *{border-top}` for rows that can draw it themselves: a row component with a static
// `ownsSeparator = true` reads this context (true for every row but the first) and puts the 1px top border
// on its OWN box. Yoga, like CSS border-box, counts that border inside the row's min-height, so the row is
// min-height tall while its content fits and content + 1px once the content outgrows it — exactly the
// prototype (a two-line TransactionRow with a chip line is 65px there, not 64). The wrapper below can only
// approximate one of those two cases (see its comment); rows without the marker keep using it.
export const ListSeparatorContext = createContext(false);

export function List({ children, card, autoHeight }: { children: ReactNode; card?: boolean; autoHeight?: boolean }) {
  const { color } = useTheme();
  const rows = Children.toArray(children);
  const body = (
    <View>
      {rows.map((child, i) => isValidElement(child) && (child.type as { ownsSeparator?: boolean }).ownsSeparator ? (
        <ListSeparatorContext.Provider key={i} value={i > 0}>{child}</ListSeparatorContext.Provider>
      ) : (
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

// Card.tsx's own padding (paddingVertical 4, paddingHorizontal 16).
const CARD_PAD = { h: 16, v: 4 };
// Performance A: the room a slice leaves around its piece of the card for the card's shadow (theme shadow.card: 24px
// blur, 8px down) — the slice clips there, so its shadow never falls on the neighbouring rows.
const SHADOW_ROOM = 40;

/**
 * One row of a `<List card>` inside a virtualised list (FlatList/SectionList), where every row is its own cell: the
 * slices of one section draw the same card as List + Card — the first rounds the top and adds the card's top padding,
 * the last the bottom — and the same separators. Each slice paints its piece of one tall card (the background runs on
 * past both clipped edges), so the side shadow is continuous and no seam shows between the rows.
 */
// `card` pads like a card the caller styled itself (the log viewer's 12/14 and its 12px top margin); `separators` off
// for rows that are lines of one block rather than rows of a list.
export function ListSlice({ index, count, autoHeight, children, card = CARD_PAD, separators = true, style }: { index: number; count: number; autoHeight?: boolean; children: ReactNode; card?: { h: number; v: number; marginTop?: number }; separators?: boolean; style?: ViewStyle }) {
  const { color, radius, shadow } = useTheme();
  const first = index === 0;
  const last = index === count - 1;
  const R = SHADOW_ROOM;
  const row = !separators ? children : isValidElement(children) && (children.type as { ownsSeparator?: boolean }).ownsSeparator ? (
    <ListSeparatorContext.Provider value={!first}>{children}</ListSeparatorContext.Provider>
  ) : (
    <View style={!first ? { borderTopWidth: 1, borderTopColor: color.rule, ...(autoHeight ? null : { marginBottom: -1 }) } : undefined}>{children}</View>
  );
  return (
    // box-none: the shadow room reaches over the neighbouring cells (a header's link) and must not take their touches.
    <View pointerEvents="box-none" style={{ overflow: 'hidden', marginHorizontal: -R, paddingHorizontal: R, ...(first && { marginTop: (card.marginTop ?? 0) - R, paddingTop: R }), ...(last && { marginBottom: -R, paddingBottom: R }) }}>
      <View
        pointerEvents="none"
        style={[{ position: 'absolute', left: R, right: R, top: first ? R : -2 * R, bottom: last ? R : -2 * R, backgroundColor: color.sheet, borderRadius: radius.card }, boxShadow(shadow.card)]}
      />
      <View style={[{ paddingHorizontal: card.h, paddingTop: first ? card.v : 0, paddingBottom: last ? card.v : 0 }, style]}>{row}</View>
    </View>
  );
}
