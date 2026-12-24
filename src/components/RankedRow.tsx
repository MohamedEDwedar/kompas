import { useContext } from 'react';
import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { RowChevron } from './Icon';
import { Avatar } from './Avatar';
import { Chip } from './Chip';
import { ListSeparatorContext } from './List';
import { MoneyText } from './MoneyText';
import { BarShare } from './charts/BarShare';
import { useTheme, statusColor } from '@/lib/theme';

// prototype/parts/7b-extra-js.html:43,46 `SUBCATS`/`PRODUCTS` row markup (`.row.two` variant with
// either a share bar or an avatar in the main column, `.t-amount`/`.t-meta` end column, chevron).
// With a category chip the content fills the row's min-height, so the row draws its own separator (List.tsx).
export const RankedRow = Object.assign(function RankedRow({ name, nameMuted, avatarInitials, avatarKey, avatarTile, chip, tag, share, sub, before, deltaCents, amountCents, amountMuted, amountWhole, delta, chevron = true, onPress }: {
  name: string;
  // prototype/parts/7b-extra-js.html:44 "Zonder bon": `<span class="name ink-2">`, unlike every other
  // row's plain (ink) name.
  nameMuted?: boolean;
  avatarInitials?: string;
  avatarKey?: string;
  chip?: { label: string; status?: 'tight' } | null;
  share?: { fraction: number; label: string; muted?: boolean; color?: string };
  // Money (`.avatar.store`): a shop's badge in the tile's box.
  avatarTile?: boolean;
  // Money: the category chip on the second line, before `sub`.
  tag?: { label: string; categoryKey: string };
  // Money: the change in `ink-2` under the amount (`.t-meta.ink-2.money`), left out at zero.
  deltaCents?: number;
  sub?: string;
  // What changed, Compare: "Last period € 36,00" on the second line.
  before?: { label: string; cents: number };
  amountCents: number;
  amountMuted?: boolean;
  // prototype/parts/7b-extra-js.html:43 SUBCATS uses eur0() (whole euros); :46 PRODUCTS uses eur() (cents).
  amountWhole?: boolean;
  delta?: { text: string; tone: 'tight' | 'fine' | 'ink-2' };
  // prototype/parts/7b-extra-js.html:44 "Zonder bon": a static (non-button) row with the same share-bar
  // shape as the others but no chevron — the only variant that needs one, so this defaults to true.
  chevron?: boolean;
  onPress?: () => void;
}) {
  const { color, size } = useTheme();
  const separator = useContext(ListSeparatorContext);
  const deltaColor = delta ? (delta.tone === 'ink-2' ? color['ink-2'] : statusColor(delta.tone).fg) : undefined;
  const body = (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: size['row-2'], paddingVertical: 8, width: '100%' }, separator && { borderTopWidth: 1, borderTopColor: color.rule }]}>
      {avatarInitials && <Avatar initials={avatarInitials} categoryKey={avatarKey} tile={avatarTile} />}
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Txt weight="500" numberOfLines={1} color={nameMuted ? color['ink-2'] : undefined} textStyle={{ flexShrink: 1 }}>{name}</Txt>
          {chip && <Chip label={chip.label} variant={chip.status ? 'status' : 'default'} status={chip.status} sm />}
        </View>
        {share ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 2 }}>
            <BarShare fraction={share.fraction} color={share.muted ? color.rule : share.color} />
            <Txt style="meta" color={color['ink-2']}>{share.label}</Txt>
          </View>
        ) : tag ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
            <Chip sm variant="category" categoryKey={tag.categoryKey} label={tag.label} />
            {sub ? <Txt style="meta" color={color['ink-2']}>{sub}</Txt> : null}
          </View>
        ) : sub ? (
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{sub}</Txt>
        ) : before ? (
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 2 }}>
            <Txt style="meta" color={color['ink-2']}>{before.label}</Txt>
            <MoneyText cents={before.cents} size="meta" color={color['ink-2']} />
          </View>
        ) : null}
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <MoneyText cents={amountCents} size="m" whole={amountWhole} color={amountMuted ? color['ink-2'] : undefined} />
        {!!deltaCents && <MoneyText cents={deltaCents} size="meta" sign="plus" color={color['ink-2']} />}
        {delta && <Txt style="small" color={deltaColor} textStyle={{ fontSize: 13, lineHeight: 18 }}>{delta.text}</Txt>}
      </View>
      {chevron && <RowChevron />}
    </View>
  );
  return onPress ? <Press onPress={onPress} style={{ width: '100%' }}>{body}</Press> : body;
}, { ownsSeparator: true as const });
