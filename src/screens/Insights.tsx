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
import { LeakRow } from '@/components/LeakRow';
import { Narration } from '@/components/Narration';
import { useNarration } from '@/hooks/useNarration';
import { HealthFigure } from '@/components/HealthFigure';
import { Txt } from '@/components/primitives/Txt';
import { LtrText } from '@/components/primitives/LtrText';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useInsights } from '@/hooks/useInsights';
import { t, tr } from '@/i18n';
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
  // Phase 8: the model's checked narration outside demo (null without a model: "Nog niets").
  const { data: narration } = useNarration();

  if (!model) return null;
  // Outside demo the basket line and the narration are prototype literals with no real source yet
  // (Phase 4 analytics, the AI phase), and an empty leaks/health section would be a bare card: each
  // shows the prototype's own "Nog niets" meta line instead.
  const nothing = <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>{t('nog-niets', lang)}</Txt>;

  return (
    <TabScreen testID="screen-insights" title={t('inzicht', lang)}>
      <CycleSelector
        label={cycleRange(rawDayMonth(model.cycle.start), rawDayMonth(model.cycle.end), lang)}
        // ponytail: the demo dataset is a single fixed cycle, so there's nothing to navigate to yet —
        // no-op, same as Transactions' own inert filter chips. Add real prev/next once cycles vary.
        onPrev={() => {}}
        onNext={() => {}}
      />

      <Breakdown
        title={t('verdeling', lang)}
        // deltaCents is 0 only outside demo, where there is no previous period yet (final review I2).
        delta={model.deltaCents !== 0 ? deltaVsLastPeriod(formatCents(model.deltaCents, { sign: 'plus', whole: true }), lang) : undefined}
        centerLabel={t('deze-periode', lang)}
        totalCents={model.variableCents}
        items={model.barPairs.map((b) => ({ key: b.key, label: b.label, cents: b.spentCents, color: categoryColor(b.colorKey) }))}
      />

      {model.trend && (
        <>
          <SectionHeader title={t('trend', lang)} link={{ label: t('vergelijk', lang), onPress: () => router.push('/insights/compare') }} />
          {/* `.card` padding 4 16 12 around `.bars12#trend12` (height 96) and its month axis. The current
              bar is `.bars12 i.cur`: the groceries gradient (7-js.html renderInsights' duplicate style
              attribute keeps only the height, so the class colour wins). */}
          <Card padded={false} style={{ paddingTop: 4, paddingHorizontal: 16, paddingBottom: 12 }}>
            <CycleBars
              values={model.trend.values}
              max={model.trend.max}
              currentIndex={model.trend.values.length - 1}
              currentColor={categoryColor('boodschappen')}
              currentColorEnd={categoryColor('boodschappen-deep')}
              median={model.trend.median}
              medianLabel={tr(`mediaan ${formatCents(model.trend.median * 100, { whole: true })}`, lang)}
              height={96}
            />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
              <Txt style="small" color={color['ink-2']}>{tr(model.trend.axisStartNl, lang)}</Txt>
              <Txt style="small" color={color['ink-2']}>{tr(model.trend.axisEndNl, lang)}</Txt>
            </View>
          </Card>
        </>
      )}

      <SectionHeader title={t('gepland-vs-werkelijk', lang)} link={{ label: t('alles', lang), onPress: () => router.push('/insights/category/boodschappen') }} />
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
            overLabel={b.over ? formatCents(b.spentCents - b.limitCents, { sign: 'plus', whole: true }) : undefined}
            amount={
              // `.barpair .amt`: 14/20 ink-2 with the spent amount bold in ink.
              <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
                <LtrText style="meta" weight="600" color={color.ink} textStyle={{ lineHeight: 20, fontSize: 14 }}>{formatCents(b.spentCents, { whole: true })}</LtrText>
                <Txt style="meta" color={color['ink-2']} textStyle={{ lineHeight: 20, fontSize: 14 }}>{` ${tr(`van ${formatCents(b.limitCents, { whole: true })}`, lang)}`}</Txt>
              </View>
            }
          />
        ))}
      </Card>

      <SectionHeader title={t('boodschappen', lang)} link={{ label: t('alles', lang), onPress: () => router.push('/insights/groceries') }} />
      {/* The donut legend labels are the receipt-item "kind" keys (7-js.html:157,160) — each one has its
          own dictionary id (design/reference/en/insights.png shows "fresh"/"drink"/"ready-made"/
          "household", not the Dutch key literal), so t(s.key) rather than the raw untranslated key. */}
      <Donut slices={model.donut.slices.map((s) => ({ key: s.key, label: t(s.key, lang), cents: s.cents, color: categoryColor(s.colorKey) }))} centerTop={model.donut.centerTop} centerBottom={model.donut.centerBottom} />
      {demo && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>{t('lidl-eur-2-14-ah-eur-2-47-jumbo-eur-2-31-gemidde', lang)}</Txt>}

      <SectionHeader title={t('online-aankopen', lang)} link={{ label: t('e-mail-2', lang), onPress: () => router.push('/settings/mail') }} />
      <OnlineShare
        cents={model.online.cents}
        caption={t('via-e-mail-herkend', lang)}
        pctLabel={pctOfVariable(model.online.pct, lang)}
        fraction={model.online.pct / 100}
        color={categoryColor('kleding')}
        breakdown={model.online.breakdown}
      />

      <SectionHeader title={t('lekken', lang)} link={{ label: t('alles', lang), onPress: () => router.push('/insights/leaks') }} />
      {model.leaks.length === 0 ? nothing : (
        <List card>
          {model.leaks.map((l) => (
            <LeakRow key={l.key} name={l.name} meta={l.meta} totalCents={l.totalCents} series={l.series} colorKey={l.colorKey} />
          ))}
        </List>
      )}

      <SectionHeader title={t('waar-ging-het-geld-heen', lang)} link={{ label: t('vergelijk', lang), onPress: () => router.push('/insights/compare') }} />
      {demo ? (
        <Narration
          fontSize={15}
          text={t('je-variabele-uitgaven-waren-eur-642-eur-120-meer', lang)}
          link={{ label: t('stijgers-en-dalers', lang), onPress: () => router.push('/insights/movers') }}
        />
      ) : narration ? (
        <Narration fontSize={15} text={narration.text} link={{ label: t('stijgers-en-dalers', lang), onPress: () => router.push('/insights/movers') }} />
      ) : nothing}

      <SectionHeader title={t('gezondheid', lang)} link={{ label: t('alles', lang), onPress: () => router.push('/insights/health') }} />
      {model.health.length === 0 ? nothing : <HealthFigure items={model.health.map((h) => ({ value: h.value, label: h.label, glyph: h.glyph, tone: h.tone, color: categoryColor(h.colorKey) }))} />}
    </TabScreen>
  );
}
