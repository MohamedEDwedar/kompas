import { goBack } from '@/navigation/goBack';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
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
import { ShareNote } from '@/components/ShareNote';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useGroceries } from '@/hooks/useGroceries';
import { t } from '@/i18n';
import { ofLimitOnTrack, withoutReceiptNote, coverage, basketIntro } from '@/i18n/compose';
import { formatCents, formatPercent } from '@/lib/money';

// prototype/parts/7b-extra-js.html:43 SUBCATS' own bar-share width is the pct scaled ×7 (a design
// choice, not a real fraction — 13 % renders as a 91 %-wide bar), reproduced as-is (ruling 0).
const SHARE_SCALE = 7;

export function InsightsGroceries() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const { data: m } = useGroceries();
  const demoShared = useSession((s) => s.demo && s.state === 'shared');

  const back = useMemo(() => ({ label: t('shopping', lang), onPress: () => goBack(router, '/shopping') }), [lang, router]);

  if (!m) return null;

  return (
    <View testID={demoShared ? 'screen-insights-groceries-shared' : 'screen-insights-groceries'} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={back} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, minHeight: 32, marginTop: 4 }}>
          <Txt style="title">{t('products', lang)}</Txt>
          <Txt style="meta" color={color['ink-2']}>{m.rangeLabel}</Txt>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, minHeight: 32 }}>
          <MoneyText cents={m.spentCents} size="l" whole />
          <Chip label={ofLimitOnTrack(formatCents(m.limitCents, { lang, whole: true }), m.status, lang)} variant="status" status={m.status} sm />
        </View>
        {m.shares && <ShareNote text={t('the-total-counts-your-share-the-rows-show-the-wh', lang)} />}

        <View style={{ marginTop: 16 }}>
          <CoverageBar
            title={t('with-receipt', lang)}
            pct={m.coveragePct}
            color={categoryColor(CATEGORY_KEY.groceries)}
            valueLabel={t('of-spending', lang)}
            note={withoutReceiptNote(formatCents(m.withoutReceipt.cents, { lang, whole: true }), lang)}
          />
        </View>

        <SectionHeader title={t('subcategories', lang)} link={{ label: t('rising-2', lang), onPress: () => router.push('/money/changed') }} />
        <List card>
          {m.rows.map((r) => (
            <RankedRow
              key={r.slug}
              name={r.name}
              chip={r.discretionary ? { label: t('discretionary-3', lang), status: 'tight' } : null}
              share={{ fraction: (r.pct * SHARE_SCALE) / 100, label: formatPercent(r.pct, { lang }) }}
              amountCents={r.cents}
              amountWhole
              delta={{ text: r.delta, tone: r.trend === 'up' ? 'tight' : r.trend === 'down' ? 'fine' : 'ink-2' }}
              onPress={() => router.push(`/shopping/products/${r.slug}`)}
            />
          ))}
          <RankedRow
            name={t('without-receipt', lang)}
            nameMuted
            share={{ fraction: (m.withoutReceipt.pct * SHARE_SCALE) / 100, label: formatPercent(m.withoutReceipt.pct, { lang }), muted: true }}
            amountCents={m.withoutReceipt.cents}
            amountMuted
            amountWhole
            chevron={false}
          />
        </List>

        <SectionHeader title={t('compare-basket', lang)} />
        {/* Phase 9: the basket is priced from the owner's receipts (engine/basket.ts); without enough prices, "Nog niets". */}
        {m.basket.length > 0 ? (
          <BasketCompare
            intro={basketIntro(m.basketStaples ?? 30, lang)}
            rows={m.basket.map((b) => ({ store: b.store, coverageLabel: coverage(b.coverage, lang), cents: b.cents }))}
          />
        ) : (
          <Txt style="meta" color={color['ink-2']}>{t('nothing-yet', lang)}</Txt>
        )}
      </ScrollView>
    </View>
  );
}
