import { View } from 'react-native';
import { Card } from './Card';
import { List } from './List';
import { PriceLine } from './PriceLine';
import { Txt } from './primitives/Txt';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { tr } from '@/i18n';
import { estimatedCount, itemsWithoutPrice } from '@/i18n/compose';

// prototype `[data-component=ShopTotals]` (Screen/ListDetail-Prices and its states): the whole list at each shop. A guess and a gap are said beside
// the total they are in, and every shop of the list has its row, also when Kompas has no price there at all (S-65); one shop at the most is called the cheapest found, never "the best": the search does not give everything a shop sells.
/** `estimated`, `missing`: how many products of the list are a guess there, or have no price. */
export interface ShopTotalView { store: string; name: string; /** Null: Kompas has no price there at all. */ cents: number | null; best: boolean; estimated: number; missing: number }

/** `says`: why no shop is named, when none is. `split`: the two shops that are cheaper than any one. */
export function ShopTotals({ rows, says, split }: { rows: ShopTotalView[]; says: string[]; split?: string }) {
  const { color } = useTheme();
  const lang = useSession((s) => s.lang);
  return (
    <Card testID="shop-totals" padded={false} style={{ marginTop: 12, paddingVertical: 14, paddingHorizontal: 16 }}>
      <Txt style="section">{tr('The whole list per shop', lang)}</Txt>
      <View style={{ marginTop: 4 }}>
        <List>
          {rows.map((r) => (
            <PriceLine key={r.store} v={{
              key: `total-${r.store}`, store: r.store, name: r.name, cents: r.cents, ...(r.cents == null ? { note: tr('no price', lang) } : {}), chips: [
                ...(r.best ? [{ chip: tr('Cheapest found', lang), tone: 'brand' as const }] : []), ...(r.estimated ? [{ chip: estimatedCount(r.estimated, lang) }] : []), ...(r.missing ? [{ chip: itemsWithoutPrice(r.missing, lang) }] : []),
              ],
            }} />
          ))}
        </List>
      </View>
      {[...says, ...(split ? [`${tr('Cheaper at two shops:', lang)} ${split}`] : [])].map((s) => <Txt key={s} style="meta" textStyle={{ marginTop: 8 }}>{s}</Txt>)}
      <Txt style="small" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{tr('From the prices Kompas found.', lang)}</Txt>
    </Card>
  );
}
