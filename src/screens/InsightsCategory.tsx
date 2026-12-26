import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { NotFound } from '@/components/NotFound';
import { MoneyText } from '@/components/MoneyText';
import { SectionHeader } from '@/components/SectionHeader';
import { CycleBars } from '@/components/charts/CycleBars';
import { List } from '@/components/List';
import { RankedRow } from '@/components/RankedRow';
import { Card } from '@/components/Card';
import { initials } from '@/components/Avatar';
import { Txt } from '@/components/primitives/Txt';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useCategory } from '@/hooks/useCategory';
import { t, tr } from '@/i18n';
import { medianLegend, typicalReference, thisPeriodDays, visits } from '@/i18n/compose';
import { formatCents, formatPercent } from '@/lib/money';

// prototype/parts/4-insights-settings.html:35-51 `Screen/InsightsCategory`.
export function InsightsCategory({ categoryKey }: { categoryKey: string }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color, space } = useTheme();
  const { data: model } = useCategory(categoryKey);

  if (model === undefined) return null; // still loading
  if (model === null) {
    return <NotFound testID="screen-insights-category-notfound" back={{ label: t('money', lang), onPress: () => goBack(router, '/money') }} icon="tag" text={t('this-category-was-not-found', lang)} action={{ label: t('to-money', lang), onPress: () => router.replace('/money') }} />;
  }

  const cat = categoryColor(categoryKey);
  const storesTotal = model.stores.reduce((a, x) => a + x.cents, 0);

  return (
    <View testID={`screen-insights-category${demo && model.differs ? '-differs' : ''}`} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('money', lang), onPress: () => goBack(router, '/money') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        {/* Title with the category dot, the amount in amount-xl, and the period line under it. */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
          <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: cat }} />
          <Txt style="title">{model.label}</Txt>
        </View>
        <View style={{ marginTop: 4, alignItems: 'flex-start' }}>
          <MoneyText cents={model.spentCents} size="xl" whole />
        </View>
        <Txt style="meta" color={color['ink-2']}>{thisPeriodDays(model.cycle.elapsed, model.cycle.days, lang)}</Txt>
        {model.differs && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{t('this-budget-counts-cash-and-what-you-still-owe-i', lang)}</Txt>}

        <Card padded={false} style={{ marginTop: 16, paddingTop: 6, paddingHorizontal: 16, paddingBottom: 14 }}>
          <CycleBars
            values={model.series}
            max={model.seriesMax}
            currentIndex={model.series.length - 1}
            currentColor={cat}
            // 1-head.html .bars12 i.cur: the groceries bar ends on --cat-boodschappen-deep; no other category
            // has a chart in the prototype, so theirs stays a flat bar in their own colour.
            currentColorEnd={categoryKey === CATEGORY_KEY.groceries ? categoryColor('boodschappen-deep') : undefined}
            median={model.medianCents != null ? model.medianCents / 100 : undefined}
            medianLabel={model.medianCents != null ? tr(`median ${formatCents(model.medianCents, { lang, whole: true })}`, lang) : undefined}
            reference={model.referenceCents != null ? { value: model.referenceCents / 100, label: typicalReference(formatCents(model.referenceCents, { lang, whole: true }), lang) } : undefined}
          />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
            <Txt style="small" color={color['ink-2']}>{tr(model.axisStart, lang)}</Txt>
            <Txt style="small" color={color['ink-2']}>{tr(model.axisEnd, lang)}</Txt>
          </View>
          {model.medianCents != null && model.referenceCents != null && (
            <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 10 }}>{medianLegend(formatCents(model.medianCents, { lang, whole: true }), formatCents(model.referenceCents, { lang, whole: true }), lang)}</Txt>
          )}
        </Card>

        {model.stores.length > 0 && (
          <>
            <SectionHeader title={t('shops-this-period', lang)} />
            <List card>
              {model.stores.map((s) => {
                const share = storesTotal > 0 ? s.cents / storesTotal : 0;
                return (
                  <RankedRow
                    key={s.name}
                    name={s.name}
                    avatarInitials={initials(s.name)}
                    avatarKey={categoryKey}
                    share={{ fraction: share, label: `${visits(s.visits, lang)} · ${formatPercent(share * 100, { lang })}` }}
                    amountCents={s.cents}
                    chevron={false}
                  />
                );
              })}
            </List>
          </>
        )}
      </ScrollView>
    </View>
  );
}
