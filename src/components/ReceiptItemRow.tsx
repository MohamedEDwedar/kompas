import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useContext } from 'react';
import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Chip } from './Chip';
import { ListSeparatorContext } from './List';
import { MoneyText } from './MoneyText';
import { useTheme, categoryColor } from '@/lib/theme';

// KINDKEY from prototype/parts/7-js.html: maps a receipt item's kind label to its category colour.
const KIND_KEY: Record<string, string> = { staple: CATEGORY_KEY.groceries, vers: 'vers', snack: CATEGORY_KEY.eatingOut, drank: CATEGORY_KEY.transport, 'kant-en-klaar': CATEGORY_KEY.clothing, huishouden: CATEGORY_KEY.household, verzorging: CATEGORY_KEY.savings, 'non-food': CATEGORY_KEY.other };

// Draws its own List separator (List.tsx ownsSeparator): with a second line the row outgrows its height by that 1 px, as in the prototype.
export const ReceiptItemRow = Object.assign(function ReceiptItemRow({ name, sub, qty, kind, kindKey, priceCents, discount, discountLabel, muted, onPress }: {
  name: string;
  // What was received, small under a translated name; then both wrap, so both can be read whole at any text size.
  sub?: string;
  qty?: string;
  kind?: string | null;
  kindKey?: string | null;
  // Optional: the muted "… N more" row (prototype/parts/3-scan-plan.html:64) has no price/chip at all.
  priceCents?: number;
  discount?: boolean;
  // ReceiptReview's own discount row appends a small inline "korting"/"discount" label after the name
  // (prototype/parts/7-js.html:145 renderReceiptItems()); ReceiptDetail's static discount row has no
  // such label (prototype/parts/3-scan-plan.html:64's own markup), so this is opt-in per caller.
  discountLabel?: string;
  muted?: boolean;
  onPress?: () => void;
}) {
  const { color } = useTheme();
  const separator = useContext(ListSeparatorContext);
  const catKey = kindKey ?? (kind ? (KIND_KEY[kind] ?? CATEGORY_KEY.other) : undefined);
  const fg = discount ? categoryColor(CATEGORY_KEY.income) : muted ? color['ink-3'] : color.ink;
  const body = (
    <View testID="receipt-item" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingVertical: 6, width: '100%', ...(separator && { borderTopWidth: 1, borderTopColor: color.rule }) }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' }}>
          <Txt color={fg} numberOfLines={sub ? undefined : 1} textStyle={{ flexShrink: 1 }}>{name}</Txt>
          {discountLabel && <Txt style="meta" color={color['ink-2']}>{discountLabel}</Txt>}
        </View>
        {sub && <Txt style="meta" color={color['ink-2']}>{sub}</Txt>}
        {qty && <Txt style="small" color={color['ink-2']} textStyle={{ fontSize: 14, lineHeight: 20 }}>{qty}</Txt>}
      </View>
      {/* Chip is alignSelf flex-start; the wrapper centres it like the prototype's `.item-row{align-items:center}`. */}
      {kind && <View style={{ alignSelf: 'center' }}><Chip label={kind} variant="category" categoryKey={catKey} sm /></View>}
      {priceCents !== undefined && <MoneyText cents={priceCents} size="m" color={discount ? fg : undefined} />}
    </View>
  );
  return onPress ? <Press onPress={onPress}>{body}</Press> : body;
}, { ownsSeparator: true as const });
