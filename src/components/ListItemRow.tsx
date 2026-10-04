import { memo, useContext } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Txt } from './primitives/Txt';
import { DataText } from './primitives/DataText';
import { Press } from './primitives/Pressable';
import { Chip } from './Chip';
import { Icon, RowChevron } from './Icon';
import { StoreDot } from './StoreMarks';
import type { IconName } from './icons.gen';
import { MoneyText } from './MoneyText';
import { ListSeparatorContext } from './List';
import { SharedMarker } from './SharedMarker';
import type { MarkerView } from '@/sharing/markerView';
import { useTheme } from '@/lib/theme';

// prototype `.row.two[data-component=ListItemRow]`: a round tickbox in the item's department colour (a ticked row is struck
// through), the name with its chips (always, quantity), a second line of parts, and the amount. The row's own words come made
// by the screen once per data change. `amountCents` undefined: no amount column; null: the dash of "no price".
// A part of the second line: words, an amount, a store's dot and name (prices), the sources' icons, a chip (an offer, "confirmed",
// "alternative?") or the spinner of a price still being looked up.
export type SubPart = string | { money: string } | { store: string; label: string } | { sources: { kind: 'app' | 'file'; label: string }[] }
  | { chip: string; icon?: IconName; tone?: 'brand' | 'plain' | 'review' } | { spin: true } | { marker: MarkerView };
export interface ItemRowView {
  id: number; name: string; color: string | null; checked: boolean; disabled?: boolean;
  always?: string; qty?: string; priv?: string; sub: SubPart[]; subChip?: string; amountCents?: number | null;
}

function Part({ p }: { p: SubPart }) {
  const { color } = useTheme();
  if (typeof p === 'string') return <Txt style="meta" color={color['ink-2']}>{p}</Txt>;
  if ('money' in p) return <Txt style="meta" numeric color={color['ink-2']}>{p.money}</Txt>;
  if ('store' in p) return <><StoreDot name={p.store} /><DataText style="meta" color={color['ink-2']}>{p.label}</DataText></>;
  if ('sources' in p) return <View style={{ flexDirection: 'row', gap: 4 }}>{p.sources.map((x) => <View key={x.kind} accessible accessibilityRole="image" accessibilityLabel={x.label}><Icon name={x.kind === 'app' ? 'store' : 'file'} size={14} color={color['ink-3']} /></View>)}</View>;
  if ('marker' in p) return <SharedMarker m={p.marker} />;
  if ('spin' in p) return <ActivityIndicator size="small" color={color.brand} style={{ width: 16, height: 16 }} />;
  return <Chip sm ci={!!p.icon} icon={p.icon} brand={p.tone === 'brand'} variant={p.tone === 'review' ? 'review' : 'default'} label={p.chip} />;
}

export const ListItemRow = Object.assign(memo(function ListItemRow({ v, tickLabel, onTick, onOpen }: { v: ItemRowView; tickLabel: string; onTick: (id: number) => void; onOpen: (id: number) => void }) {
  const { color, size } = useTheme();
  const c = v.color ?? color['ink-3'];
  // Its own `.list > * + *` border (List.tsx ownsSeparator): a row whose second line holds a chip grows by that 1px, as in the prototype.
  const separator = useContext(ListSeparatorContext);
  return (
    <View testID={`item-${v.id}`} style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: size['row-2'], paddingVertical: 8, width: '100%' }, separator && { borderTopWidth: 1, borderTopColor: color.rule }]}>
      <Press
        onPress={() => onTick(v.id)} disabled={v.disabled} hitSlop={8} accessibilityRole="checkbox" accessibilityState={{ checked: v.checked, disabled: v.disabled }} accessibilityLabel={tickLabel}
        style={{ width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: c, backgroundColor: v.checked ? c : 'transparent', alignItems: 'center', justifyContent: 'center' }}
      >
        {v.checked ? <Icon name="check" size={16} strokeWidth={3} color={color['on-brand']} /> : null}
      </Press>
      <Press onPress={() => onOpen(v.id)} accessibilityRole="button" style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minWidth: 0 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <DataText weight="500" numberOfLines={1} color={v.checked ? color['ink-2'] : undefined} textStyle={[{ flexShrink: 1 }, v.checked && { textDecorationLine: 'line-through' }]}>{v.name}</DataText>
            {v.always ? <Chip sm ci icon="repeat" label={v.always} /> : null}
            {v.qty ? <Chip sm label={v.qty} /> : null}
            {v.priv ? <Chip sm ci icon="lock" label={v.priv} /> : null}
          </View>
          {v.sub.length > 0 || v.subChip ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 2, marginTop: 2 }}>
              {v.sub.map((p, i) => <Part key={i} p={p} />)}
              {v.subChip ? <Chip sm label={v.subChip} /> : null}
            </View>
          ) : null}
        </View>
        {v.amountCents === undefined ? null : v.amountCents === null ? <Txt style="amount" color={color['ink-2']}>–</Txt> : <MoneyText cents={v.amountCents} size="m" />}
        <RowChevron />
      </Press>
    </View>
  );
}), { ownsSeparator: true as const });
