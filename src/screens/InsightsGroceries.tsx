import { useMemo } from 'react';
import { useRouter } from 'expo-router';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { MoneyText } from '@/components/MoneyText';
import { Chip } from '@/components/Chip';
import { CoverageBar } from '@/components/charts/CoverageBar';
import { SectionHeader } from '@/components/SectionHeader';
import { List } from '@/components/List';
import { RankedRow } from '@/components/RankedRow';
import { BasketCompare } from '@/components/BasketCompare';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useGroceries } from '@/hooks/useGroceries';
import { t } from '@/i18n';
import { ofLimitOnTrack, withoutReceiptNote, coverage } from '@/i18n/compose';
import { formatCents } from '@/lib/money';

// prototype/parts/7b-extra-js.html:43 SUBCATS' own bar-share width is the pct scaled ×7 (a design
// choice, not a real fraction — 13 % renders as a 91 %-wide bar), reproduced as-is (ruling 0).
const SHARE_SCALE = 7;

export function InsightsGroceries() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color, space } = useTheme();
  const { data: m } = useGroceries();

  const back = useMemo(() => ({ label: t('inzicht', lang), onPress: () => router.back() }), [lang, router]);

  if (!m) return null;

  return (
    <View testID="screen-insights-groceries" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={back} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, minHeight: 32, marginTop: 4 }}>
          <Txt style="title">{m.title}</Txt>
          <Txt style="meta" color={color['ink-2']}>{m.rangeLabel}</Txt>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, minHeight: 32 }}>
          <MoneyText cents={m.spentCents} size="l" whole />
          <Chip label={ofLimitOnTrack(formatCents(m.limitCents, { whole: true }), m.status, lang)} variant="status" status={m.status} sm />
        </View>

        <View style={{ marginTop: 16 }}>
          <CoverageBar
            title={t('met-bon', lang)}
            pct={m.coveragePct}
            color={categoryColor('boodschappen')}
            valueLabel={t('van-de-uitgaven', lang)}
            note={withoutReceiptNote(formatCents(m.withoutReceipt.cents, { whole: true }), lang)}
          />
        </View>

        <SectionHeader title={t('subcategorie-n', lang)} link={{ label: t('stijgers', lang), onPress: () => router.push('/insights/movers') }} />
        <List card>
          {m.rows.map((r) => (
            <RankedRow
              key={r.slug}
              name={r.name}
              chip={r.discretionary ? { label: t('discretionair-3', lang), status: 'tight' } : null}
              share={{ fraction: (r.pct * SHARE_SCALE) / 100, label: `${r.pct} %` }}
              amountCents={r.cents}
              amountWhole
              delta={{ text: r.delta, tone: r.trend === 'up' ? 'tight' : r.trend === 'down' ? 'fine' : 'ink-2' }}
              onPress={() => router.push(`/insights/groceries/${r.slug}`)}
            />
          ))}
          <RankedRow
            name={t('zonder-bon', lang)}
            nameMuted
            share={{ fraction: (m.withoutReceipt.pct * SHARE_SCALE) / 100, label: `${m.withoutReceipt.pct} %`, muted: true }}
            amountCents={m.withoutReceipt.cents}
            amountMuted
            amountWhole
            chevron={false}
          />
        </List>

        <SectionHeader title={t('mandje-vergelijken', lang)} />
        {/* The basket and its "30 vaste boodschappen" intro are demo data until Phase 4's price history. */}
        {demo ? (
          <BasketCompare
            intro={t('je-30-vaste-boodschappen-tegen-de-laatste-prijs-', lang)}
            rows={m.basket.map((b) => ({ store: b.store, coverageLabel: coverage(b.coverage, lang), cents: b.cents }))}
          />
        ) : (
          <Txt style="meta" color={color['ink-2']}>{t('nog-niets', lang)}</Txt>
        )}
      </ScrollView>
    </View>
  );
}
