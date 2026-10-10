import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { Button } from '../Button';
import { Chip } from '../Chip';
import { Tile } from '../Tile';
import { MoneyText } from '../MoneyText';
import { LtrText } from '../primitives/LtrText';
import { useSheetSticky } from '../Sheet';
import { List } from '../List';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession, type Lang } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useClock } from '@/lib/clock';
import { useAccountsSheet, type AccountsSheetRow } from '@/hooks/useAccounts';
import { t, trStored } from '@/i18n';
import { relativeDay } from '@/lib/dates';
import { savingsGoalSub } from '@/i18n/compose';

// prototype/parts/5b-extra-sheets.html:1-15 Sheet/Accounts. Each current account's sub line is its mask and
// its balance day ("NL•• •••• 1234 · gisteren", the dataset's balance as of yesterday — close-out triage
// #14 aligned the prototype, which showed per-account sync times the data model never had); a savings
// account shows its goal ("· spaardoel Buffer"). Account names are the demo's own short names
// ("ABN AMRO betaal"), translated like the prototype does ("ABN AMRO current").
function AccountRow({ a, index, now, lang }: { a: AccountsSheetRow; index: number; now: Date; lang: Lang }) {
  const { color } = useTheme();
  const icon = a.role === 'savings' ? 'star' : 'bank';
  const tint = a.role === 'savings' ? categoryColor(CATEGORY_KEY.savings) : index === 0 ? color.brand : categoryColor('vers');
  const sub = a.role === 'savings' && a.goalLabel ? savingsGoalSub(a.ibanMasked, a.goalLabel, lang) : a.balanceAsOf ? `${a.ibanMasked} · ${relativeDay(a.balanceAsOf, now, lang)}` : a.ibanMasked;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 8 }}>
      <Tile icon={icon} color={tint} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Txt weight="500" numberOfLines={1}>{trStored(a.name, lang)}</Txt>
          {!a.inBudget && <Chip sm label={t('not-counted', lang)} />}
        </View>
        <LtrText style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{sub}</LtrText>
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
  const closeSheet = useOverlay((s) => s.closeSheet);
  const { data } = useAccountsSheet();

  useSheetSticky(<Button label={t('manage-accounts', lang)} variant="secondary" onPress={() => { closeSheet(); router.push('/settings/sources/banks'); }} />);

  if (!data) return null;

  return (
    <>
      <Txt style="title">{t('balance-per-account', lang)}</Txt>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{t('only-accounts-with-count-in-budget-are-included', lang)}</Txt>
      {/* `.list` (5b-extra-sheets.html:6): List draws `.list > * + *`'s rule inside each row's own min-height
          (border-box), as the prototype does — hand-rolled wrappers added 1px per row. */}
      <View style={{ marginTop: 12 }}>
        <List>
          {[
            ...data.rows.map((a, i) => <AccountRow key={a.id} a={a} index={i} now={now} lang={lang} />),
            // `.kv` (align-items:baseline, min-height 48): the total's text sits at the top of its row.
            <View key="total" style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', minHeight: 48 }}>
              <Txt weight="600">{t('balance-for-budget', lang)}</Txt>
              <MoneyText cents={data.totalCents} size="m" color={color.ink} />
            </View>,
          ]}
        </List>
      </View>
    </>
  );
}
