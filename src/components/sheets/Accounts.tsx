import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { Button } from '../Button';
import { Chip } from '../Chip';
import { Tile } from '../Tile';
import { MoneyText } from '../MoneyText';
import { LtrText } from '../primitives/LtrText';
import { useSheetSticky } from '../Sheet';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession, type Lang } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useClock } from '@/lib/clock';
import { useAccountsSheet, type AccountsSheetRow } from '@/hooks/useAccounts';
import { t, tr } from '@/i18n';
import { relativeDay } from '@/lib/dates';

// prototype/parts/5b-extra-sheets.html:1-15 Sheet/Accounts. The prototype shows a per-account sync time
// ("14:02") the data model doesn't record (accounts.balanceAsOf is a date, not a timestamp — only the
// account-wide lastSyncAt setting has a time, and Today already shows that); this shows each account's own
// balanceAsOf date instead, the closest real value the data layer has.
function AccountRow({ a, index, now, lang }: { a: AccountsSheetRow; index: number; now: Date; lang: Lang }) {
  const { color } = useTheme();
  const icon = a.role === 'savings' ? 'star' : 'bank';
  const tint = a.role === 'savings' ? categoryColor('sparen') : index === 0 ? color.brand : categoryColor('vers');
  const sub = a.role === 'savings' && a.goalLabel ? `${a.ibanMasked} · ${tr(a.goalLabel, lang)}` : a.balanceAsOf ? `${a.ibanMasked} · ${relativeDay(a.balanceAsOf, now, lang)}` : a.ibanMasked;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 8 }}>
      <Tile icon={icon} color={tint} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Txt weight="500" numberOfLines={1}>{a.name}</Txt>
          {!a.inBudget && <Chip sm label={t('telt-niet-mee', lang)} />}
        </View>
        <LtrText style="meta" color={color['ink-2']} numberOfLines={1}>{sub}</LtrText>
      </View>
      {a.balanceCents != null && <MoneyText cents={a.balanceCents} size="m" color={a.inBudget ? color.ink : color['ink-2']} />}
    </View>
  );
}

export function Accounts() {
  const lang = useSession((s) => s.lang);
  const now = useClock();
  const router = useRouter();
  const { color } = useTheme();
  const { closeSheet } = useOverlay();
  const { data } = useAccountsSheet();

  useSheetSticky(<Button label={t('rekeningen-beheren', lang)} variant="secondary" onPress={() => { closeSheet(); router.push('/settings/banks'); }} />);

  if (!data) return null;

  return (
    <>
      <Txt style="title">{t('saldo-per-rekening', lang)}</Txt>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{t('alleen-rekeningen-met-meetellen-in-budget-tellen', lang)}</Txt>
      <View style={{ marginTop: 12 }}>
        {data.rows.map((a, i) => (
          <View key={a.id} style={i > 0 ? { borderTopWidth: 1, borderTopColor: color.rule } : undefined}>
            <AccountRow a={a} index={i} now={now} lang={lang} />
          </View>
        ))}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 48, borderTopWidth: 1, borderTopColor: color.rule }}>
          <Txt weight="600">{t('saldo-voor-budget', lang)}</Txt>
          <MoneyText cents={data.totalCents} size="m" color={color.ink} />
        </View>
      </View>
    </>
  );
}
