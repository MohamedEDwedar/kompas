import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { TabScreen } from '@/components/TabScreen';
import { CycleSelector } from '@/components/CycleSelector';
import { Card } from '@/components/Card';
import { Breakdown } from '@/components/Breakdown';
import { CycleBars } from '@/components/charts/CycleBars';
import { SectionHeader } from '@/components/SectionHeader';
import { BarPair } from '@/components/charts/BarPair';
import { Donut } from '@/components/charts/Donut';
import { OnlineShare } from '@/components/OnlineShare';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { Txt } from '@/components/primitives/Txt';
import { LtrText } from '@/components/primitives/LtrText';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useInsights } from '@/hooks/useInsights';
import { t, tr } from '@/i18n';
import { labelIdOf } from '@/i18n/keyIds';
import { cycleRange, deltaVsLastPeriod, pctOfVariable } from '@/i18n/compose';
import { rawDayMonth } from '@/lib/dates';
import { formatCents } from '@/lib/money';

// prototype/parts/4-insights-settings.html:1-33, renderInsights() (7-js.html:155-170).
export function Insights() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const { data: model } = useInsights();

  if (!model) return null;
  return (
    <TabScreen testID="screen-money" title={t('money', lang)}>
      <CycleSelector
        label={cycleRange(rawDayMonth(model.cycle.start), rawDayMonth(model.cycle.end), lang)}
        // ponytail: the demo dataset is a single fixed cycle, so there's nothing to navigate to yet —
        // no-op, same as Transactions' own inert filter chips. Add real prev/next once cycles vary.
        onPrev={() => {}}
        onNext={() => {}}
      />

      <View style={{ marginTop: 14 }}>
        <List card>
          <ListRow two title={t('transactions', lang)} sub={t('bank-and-cash', lang)} tile={{ icon: 'tx', color: color.brand }} chevron onPress={() => router.push('/money/transactions')} />
        </List>
      </View>

      <Breakdown
        title={t('breakdown', lang)}
        // deltaCents is 0 only outside demo, where there is no previous period yet (final review I2).
        delta={model.deltaCents !== 0 ? deltaVsLastPeriod(formatCents(model.deltaCents, { lang, sign: 'plus', whole: true }), lang) : undefined}
        centerLabel={t('this-period', lang)}
        totalCents={model.variableCents}
        items={model.barPairs.map((b) => ({ key: b.key, label: b.label, cents: b.spentCents, color: categoryColor(b.colorKey) }))}
      />

      {model.trend && (
        <>
          <SectionHeader title={t('trend', lang)} link={{ label: t('compare-2', lang), onPress: () => router.push('/money/compare') }} />
          {/* `.card` padding 4 16 12 around `.bars12#trend12` (height 96) and its month axis. The current
              bar is `.bars12 i.cur`: the groceries gradient (7-js.html renderInsights' duplicate style
              attribute keeps only the height, so the class colour wins). */}
          <Card padded={false} style={{ paddingTop: 4, paddingHorizontal: 16, paddingBottom: 12 }}>
            <CycleBars
              values={model.trend.values}
              max={model.trend.max}
              currentIndex={model.trend.values.length - 1}
              currentColor={categoryColor(CATEGORY_KEY.groceries)}
              currentColorEnd={categoryColor('boodschappen-deep')}
              median={model.trend.median}
              medianLabel={tr(`median ${formatCents(model.trend.median * 100, { lang, whole: true })}`, lang)}
              height={96}
            />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
              <Txt style="small" color={color['ink-2']}>{tr(model.trend.axisStart, lang)}</Txt>
              <Txt style="small" color={color['ink-2']}>{tr(model.trend.axisEnd, lang)}</Txt>
            </View>
          </Card>
        </>
      )}

      <SectionHeader title={t('planned-vs-actual', lang)} link={{ label: t('all', lang), onPress: () => router.push('/money/category/boodschappen') }} />
      <Card padded={false} style={{ paddingVertical: 4, paddingHorizontal: 16 }}>
        {model.barPairs.map((b, i) => (
          <BarPair
            key={b.key}
            divider={i > 0}
            label={b.label}
            color={categoryColor(b.colorKey)}
            plannedFraction={b.plannedFraction}
            actualFraction={b.actualFraction}
            over={b.over}
            overLabel={b.over ? formatCents(b.spentCents - b.limitCents, { lang, sign: 'plus', whole: true }) : undefined}
            amount={
              // `.barpair .amt`: 14/20 ink-2 with the spent amount bold in ink.
              <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
                <LtrText style="meta" weight="600" color={color.ink} textStyle={{ lineHeight: 20, fontSize: 14 }}>{formatCents(b.spentCents, { lang, whole: true })}</LtrText>
                <Txt style="meta" color={color['ink-2']} textStyle={{ lineHeight: 20, fontSize: 14 }}>{` ${tr(`of ${formatCents(b.limitCents, { lang, whole: true })}`, lang)}`}</Txt>
              </View>
            }
          />
        ))}
      </Card>

      <SectionHeader title={t('groceries', lang)} link={{ label: t('all', lang), onPress: () => router.push('/shopping/products') }} />
      {/* The donut legend labels are the receipt-item "kind" keys (7-js.html:157,160) — each one has its
          own dictionary id (design/reference/en/insights.png shows "fresh"/"drink"/"ready-made"/
          "household", not the Dutch key literal), so t(s.key) rather than the raw untranslated key. */}
      <Donut slices={model.donut.slices.map((s) => ({ key: s.key, label: t(labelIdOf(s.key), lang), cents: s.cents, color: categoryColor(s.colorKey) }))} centerTop={model.donut.centerTop} centerBottom={model.donut.centerBottom} />
      {demo && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>{t('lidl-eur-2-14-ah-eur-2-47-jumbo-eur-2-31-average', lang)}</Txt>}

      <SectionHeader title={t('receipts-from-e-mail', lang)} link={{ label: t('sources', lang), onPress: () => router.push('/settings/sources') }} />
      <OnlineShare
        cents={model.online.cents}
        caption={t('recognised-via-e-mail', lang)}
        pctLabel={pctOfVariable(model.online.pct, lang)}
        fraction={model.online.pct / 100}
        color={categoryColor(CATEGORY_KEY.clothing)}
        breakdown={model.online.breakdown}
      />

      <SectionHeader title={t('what-changed', lang)} />
      <List card>
        <ListRow title={t('leaks', lang)} tile={{ icon: 'drop', color: categoryColor(CATEGORY_KEY.eatingOut) }} chevron onPress={() => router.push('/money/leaks')} />
        <ListRow title={t('rising-2', lang)} tile={{ icon: 'trend', color: categoryColor(CATEGORY_KEY.clothing) }} chevron onPress={() => router.push('/money/rising')} />
        <ListRow title={t('compare', lang)} tile={{ icon: 'compare', color: color.brand }} chevron onPress={() => router.push('/money/compare')} />
      </List>
    </TabScreen>
  );
}
