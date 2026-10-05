import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { LtrText } from './primitives/LtrText';
import { Avatar } from './Avatar';
import { Button } from './Button';
import { KvRow } from './KvRow';
import { MoneyText } from './MoneyText';
import { Card } from './Card';
import { Press } from './primitives/Pressable';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { t, trStored } from '@/i18n';
import { amountOn } from '@/i18n/compose';
import { formatCents } from '@/lib/money';

// prototype/parts/4b-extra-screens.html:217-222 `.card[data-component=LiabilityCard]`. `next`'s value
// carries the `.t-amount` class (RTL-isolated per prototype/parts/1-head.html:124), `last`'s the
// lighter `.t-meta` class (not in that isolate list) — see i18n/compose.ts's `amountOn`.
export function LiabilityCard({ name, initials, sourcesLabel, outstandingCents, balanceUnknown = false, next, last, onAdjust, onAddPurchase }: {
  name: string;
  initials: string;
  sourcesLabel: string | null;
  outstandingCents: number;
  /** No purchase known and no balance typed (decision 7.1): "balance unknown · Edit" stands where the amount would, and counts 0. */
  balanceUnknown?: boolean;
  next: { cents: number; date: string } | null;
  last: { cents: number; date: string } | null;
  onAdjust: () => void;
  onAddPurchase: () => void;
}) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  return (
    <Card style={{ marginTop: 16, paddingVertical: 14, paddingHorizontal: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Avatar initials={initials} categoryKey={CATEGORY_KEY.outstanding} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt weight="600" numberOfLines={1}>{trStored(name, lang)}</Txt>
          {sourcesLabel && <Txt style="meta" color={color['ink-2']}>{sourcesLabel}</Txt>}
        </View>
        {/* prototype/parts/4b-extra-screens.html:218 `.t-amount-l` shows the headline as whole euros
            ("€ 412", no cents) — the KvRow amounts below it keep the cents. */}
        {balanceUnknown
          ? <Press onPress={onAdjust}><Txt weight="500" color={color.brand}>{t('balance-unknown-edit', lang)}</Txt></Press>
          : <MoneyText cents={outstandingCents} size="l" whole />}
      </View>
      <View style={{ marginTop: 8 }}>
        {next && <KvRow k={t('next-instalment', lang)} v={<LtrText style="amount">{amountOn(formatCents(next.cents, { lang }), next.date, lang)}</LtrText>} />}
        {last && <KvRow k={t('last-payment', lang)} v={<Txt style="meta">{amountOn(formatCents(last.cents, { lang }), last.date, lang)}</Txt>} />}
      </View>
      {/* The prototype's unknown-balance card has no buttons: the one action is the Edit in the headline. */}
      {!balanceUnknown && (
        <View style={{ flexDirection: 'row', gap: 12, marginTop: 12 }}>
          <View style={{ flex: 1 }}><Button label={t('edit', lang)} variant="secondary" height={40} fontSize={14} onPress={onAdjust} /></View>
          <View style={{ flex: 1 }}><Button label={t('add-purchase', lang)} variant="secondary" height={40} fontSize={14} onPress={onAddPurchase} /></View>
        </View>
      )}
    </Card>
  );
}
