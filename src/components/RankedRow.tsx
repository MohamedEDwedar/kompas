import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Icon } from './Icon';
import { Avatar } from './Avatar';
import { Chip } from './Chip';
import { MoneyText } from './MoneyText';
import { useTheme, categoryColor, statusColor } from '@/lib/theme';

// prototype/parts/7b-extra-js.html:43,46 `SUBCATS`/`PRODUCTS` row markup (`.row.two` variant with
// either a share bar or an avatar in the main column, `.t-amount`/`.t-meta` end column, chevron).
export function RankedRow({ name, nameMuted, avatarInitials, avatarKey, chip, share, sub, amountCents, amountMuted, amountWhole, delta, chevron = true, onPress }: {
  name: string;
  // prototype/parts/7b-extra-js.html:44 "Zonder bon": `<span class="name ink-2">`, unlike every other
  // row's plain (ink) name.
  nameMuted?: boolean;
  avatarInitials?: string;
  avatarKey?: string;
  chip?: { label: string; status?: 'tight' } | null;
  share?: { fraction: number; label: string; muted?: boolean };
  sub?: string;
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
  const deltaColor = delta ? (delta.tone === 'ink-2' ? color['ink-2'] : statusColor(delta.tone).fg) : undefined;
  const body = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: size['row-2'], paddingVertical: 8, width: '100%' }}>
      {avatarInitials && <Avatar initials={avatarInitials} categoryKey={avatarKey} />}
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Txt weight="500" numberOfLines={1} color={nameMuted ? color['ink-2'] : undefined} textStyle={{ flexShrink: 1 }}>{name}</Txt>
          {chip && <Chip label={chip.label} variant={chip.status ? 'status' : 'default'} status={chip.status} sm />}
        </View>
        {share ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 2 }}>
            <View style={{ width: 80, height: 6, borderRadius: 3, backgroundColor: color.rule, marginEnd: 8, overflow: 'hidden' }}>
              <View style={{ width: `${Math.min(100, share.fraction * 100)}%`, height: '100%', borderRadius: 3, backgroundColor: share.muted ? color.rule : categoryColor('boodschappen') }} />
            </View>
            <Txt style="meta" color={color['ink-2']}>{share.label}</Txt>
          </View>
        ) : sub ? (
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{sub}</Txt>
        ) : null}
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <MoneyText cents={amountCents} size="m" whole={amountWhole} color={amountMuted ? color['ink-2'] : undefined} />
        {delta && <Txt style="small" color={deltaColor} textStyle={{ fontSize: 13, lineHeight: 18 }}>{delta.text}</Txt>}
      </View>
      {chevron && <Icon name="chev-r" size={20} color={color['ink-3']} />}
    </View>
  );
  return onPress ? <Press onPress={onPress} style={{ width: '100%' }}>{body}</Press> : body;
}
