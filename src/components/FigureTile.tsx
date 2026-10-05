import { View } from 'react-native';
import type { ReactNode } from 'react';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Card } from './Card';
import { Icon } from './Icon';
import { MoneyText } from './MoneyText';
import { useTheme, tint } from '@/lib/theme';
import { dirOf } from '@/i18n';
import { useSession } from '@/state/session';

// kompas-ui-spec.md §4 FigureTile (24 Sep 2026): a card with a kicker, a `figure` amount and one or two
// meta lines; `wide` puts a trailing side (sparkline + brand link) on the same row. Screens pass the
// meta lines, a MiniTrack or a status chip as children.
export function FigureTile({ kicker, cents, value, wide, side, onPress, children }: { kicker: string; cents: number; /** Stands where the amount would ("balance unknown · Edit"). */ value?: ReactNode; wide?: boolean; side?: ReactNode; onPress?: () => void; children?: ReactNode }) {
  const { color } = useTheme();
  const body = (
    <Card padded={false} testID="figure-tile" style={{ flex: 1, paddingVertical: 14, paddingHorizontal: 16, ...(wide && { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }) }}>
      {/* `.fig.wide > div` is a plain block (no gap); a narrow `.fig` is itself the 2 px gapped column. */}
      <View style={{ flexShrink: 1, gap: wide ? 0 : 2 }}>
        <Txt style="kicker" color={color['ink-2']}>{kicker}</Txt>
        <View style={{ marginTop: 2, alignItems: 'flex-start' }}>{value ?? <MoneyText cents={cents} size="figure" color={color.ink} />}</View>
        {children}
      </View>
      {side}
    </Card>
  );
  // A tile with a typed value and no press target ("balance unknown · Edit") gets the one-level wrapper a pressable tile has: a bare flex:1 card
  // adds its padding to its share of the row, and the tile next to it ends up narrower.
  // ponytail: other bare tiles keep their old layout (the Today-Negative frame still matches only because of it); give them the wrapper when that frame's rent chip is derived.
  return onPress ? <Press onPress={onPress} style={{ flex: 1 }}>{body}</Press> : value != null ? <View style={{ flex: 1 }}>{body}</View> : body;
}

// `.fig .m` — a 13/18 ink-2 line that may carry a status chip.
export function FigureMeta({ children }: { children: ReactNode }) {
  const { color } = useTheme();
  return <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>{typeof children === 'string' ? <Txt color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 18 }}>{children}</Txt> : children}</View>;
}
export function FigureMetaText({ children }: { children: string }) {
  const { color } = useTheme();
  return <Txt color={color['ink-2']} textStyle={{ fontSize: 13, lineHeight: 18 }}>{children}</Txt>;
}

// `.fig .go` — the brand link on a wide tile ("2 rekeningen ›").
export function FigureLink({ label }: { label: string }) {
  const { color } = useTheme();
  const rtl = dirOf(useSession((s) => s.lang)) === 'rtl';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
      <Txt weight="500" color={color.brand} textStyle={{ fontSize: 13, lineHeight: 18 }}>{label}</Txt>
      <Icon name="chev-r" size={16} color={color['ink-3']} style={rtl ? { transform: [{ scaleX: -1 }] } : undefined} />
    </View>
  );
}

// `.mini-track`: a 6 px track in the colour at 14 %, filled by segments (a `dim` segment at 45 %).
export function MiniTrack({ color, segments }: { color: string; segments: { fraction: number; dim?: boolean }[] }) {
  return (
    <View testID="mini-track" style={{ height: 6, borderRadius: 3, backgroundColor: tint(color, 0.14), marginTop: 10, flexDirection: 'row', gap: 2, overflow: 'hidden' }}>
      {segments.map((s, i) => <View key={i} style={{ width: `${Math.round(s.fraction * 100)}%`, borderRadius: 3, backgroundColor: s.dim ? tint(color, 0.45) : color }} />)}
    </View>
  );
}
