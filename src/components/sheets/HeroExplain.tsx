import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { Press } from '../primitives/Pressable';
import { Button } from '../Button';
import { MoneyText } from '../MoneyText';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useToday } from '@/hooks/useToday';
import { t, trStored } from '@/i18n';
import { perDayDays } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { formatDay } from '@/lib/dates';

// prototype/parts/5-sheets.html:106-118 Sheet/HeroExplain: a `.kv` row per line item, each one a link back
// to where that number comes from, then the safe-to-spend total and the per-day meta row. `.kv` is
// `align-items:baseline` with a min-height, so the text sits at the top of each row (not centred), and
// `.list > * + *` rules every row after the first, the per-day row included.
export function HeroExplain() {
  const lang = useSession((s) => s.lang);
  const router = useRouter();
  const { color } = useTheme();
  const closeSheet = useOverlay((s) => s.closeSheet);
  const openSheet = useOverlay((s) => s.openSheet);
  const { data: model } = useToday();

  useSheetSticky(<Button label={t('close', lang)} variant="secondary" onPress={closeSheet} />);

  if (!model?.explain) return null;
  const e = model.explain;

  const rows: { label: string; amountCents: number; onPress: () => void; detail?: { label: string; date: string; amountCents: number }[] }[] = [
    { label: t('income-this-period', lang), amountCents: e.incomeCents, onPress: () => { closeSheet(); openSheet('income'); } },
    { label: t('fixed-costs-3', lang), amountCents: e.fixedCents, onPress: () => { closeSheet(); router.push('/plan/fixed'); } },
    { label: t('yearly-fixed-costs-2', lang), amountCents: e.provisionsCents, onPress: () => { closeSheet(); router.push('/plan/provisions'); } },
    { label: t('savings-buffer', lang), amountCents: e.savingsCents, onPress: () => { closeSheet(); router.push('/plan/goals'); } },
    ...(e.instalmentsCents > 0 ? [{ label: t('instalments-due', lang), amountCents: e.instalmentsCents, onPress: () => { closeSheet(); router.push('/plan/outstanding'); }, detail: e.instalments }] : []),
    { label: t('variable-spent', lang), amountCents: e.variableCents, onPress: () => { closeSheet(); router.push('/money/transactions'); } },
  ];

  return (
    <>
      <Txt style="title">{t('how-is-this-calculated', lang)}</Txt>
      <View style={{ marginTop: 12 }}>
        {rows.map((r, i) => (
          <View key={r.label}>
            <Press
              onPress={r.onPress}
              style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', minHeight: 48, borderTopWidth: i > 0 ? 1 : 0, borderTopColor: color.rule }}
            >
              <Txt>{r.label}</Txt>
              <MoneyText cents={r.amountCents} size="m" color={color.ink} />
            </Press>
            {/* The instalments behind the row, one quiet line each: shop, day and amount (the prototype's "Klarna · bol.com · 5 Oct · € 103,00"). */}
            {r.detail?.map((d) => (
              <Txt key={`${d.label}${d.date}`} style="meta" color={color['ink-2']} textStyle={{ paddingBottom: 8 }}>{`${trStored(d.label, lang)} · ${formatDay(d.date, lang)} · ${formatCents(d.amountCents, { lang })}`}</Txt>
            ))}
          </View>
        ))}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', minHeight: 48, borderTopWidth: 1, borderTopColor: color.rule }}>
          <Txt weight="500">{t('left-to-spend', lang)}</Txt>
          <MoneyText cents={e.freeCents} size="m" color={color.ink} />
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', minHeight: 40, borderTopWidth: 1, borderTopColor: color.rule }}>
          <Txt style="meta" color={color['ink-2']}>{perDayDays(e.days, lang)}</Txt>
          <MoneyText cents={e.perDayCents} size="meta" color={color['ink-2']} />
        </View>
      </View>
    </>
  );
}
