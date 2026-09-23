import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { TabScreen } from '@/components/TabScreen';
import { CycleSelector } from '@/components/CycleSelector';
import { Card } from '@/components/Card';
import { Chip } from '@/components/Chip';
import { KvRow } from '@/components/KvRow';
import { MoneyText } from '@/components/MoneyText';
import { SectionHeader } from '@/components/SectionHeader';
import { BarPair } from '@/components/charts/BarPair';
import { Donut } from '@/components/charts/Donut';
import { OnlineShare } from '@/components/OnlineShare';
import { List } from '@/components/List';
import { LeakRow } from '@/components/LeakRow';
import { Narration } from '@/components/Narration';
import { HealthFigure } from '@/components/HealthFigure';
import { Txt } from '@/components/primitives/Txt';
import { LtrText } from '@/components/primitives/LtrText';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useInsights } from '@/hooks/useInsights';
import { t, tr } from '@/i18n';
import { cycleRange, pctOfVariable } from '@/i18n/compose';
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

      <Card style={{ marginTop: 12, paddingVertical: 14 }}>
        {/* 4-insights-settings.html:6 `.kv` with only a `.k b` label: KvRow's `bold` slot, no plain `k` text. */}
        <KvRow bold={t('variabel-deze-periode', lang)} k={null} v={<MoneyText cents={model.variableCents} size="l" whole />} />
        {/* deltaCents is 0 only outside demo, where there is no previous period yet (final review I2). */}
        {model.deltaCents !== 0 && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Chip variant="status" status="over" sm label={formatCents(model.deltaCents, { sign: 'plus', whole: true })} />
            <Txt style="meta" color={color['ink-2']}>{t('ten-opzichte-van-vorige-periode', lang)}</Txt>
          </View>
        )}
      </Card>

      <SectionHeader title={t('gepland-vs-werkelijk', lang)} link={{ label: t('alles', lang), onPress: () => router.push('/insights/category/boodschappen') }} />
      <Card padded={false} style={{ paddingVertical: 6, paddingHorizontal: 16 }}>
        {model.barPairs.map((b) => (
          <BarPair
            key={b.key}
            label={b.label}
            color={categoryColor(b.colorKey)}
            plannedFraction={b.plannedFraction}
            actualFraction={b.actualFraction}
            over={b.over}
            amount={
              // Same "bold spent + plain van-limit" run as PaceRuler.tsx (7-js.html's own ruler() and
              // renderInsights() barpair both build this shape) — reused verbatim. `.barpair .amt` is
              // its own class (not `.t-meta`), so — like `.lbl` in BarPair.tsx — it gets neither the
              // inherited 24px line-height nor the Arabic 15px bump; both pinned explicitly here.
              <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
                <LtrText style="meta" weight="600" color={color.ink} textStyle={{ lineHeight: 24, fontSize: 14 }}>{formatCents(b.spentCents, { whole: true })}</LtrText>
                <Txt style="meta" color={color['ink-2']} textStyle={{ lineHeight: 24, fontSize: 14 }}>{` ${tr(`van ${formatCents(b.limitCents, { whole: true })}`, lang)}`}</Txt>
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
      ) : nothing}

      <SectionHeader title={t('gezondheid', lang)} link={{ label: t('alles', lang), onPress: () => router.push('/insights/health') }} />
      {model.health.length === 0 ? nothing : <HealthFigure items={model.health.map((h) => ({ value: h.value, label: h.label, glyph: h.glyph, tone: h.tone, color: categoryColor(h.colorKey) }))} />}
    </TabScreen>
  );
}
