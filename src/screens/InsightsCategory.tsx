import { useRouter } from 'expo-router';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { MoneyText } from '@/components/MoneyText';
import { SectionHeader } from '@/components/SectionHeader';
import { CycleBars } from '@/components/charts/CycleBars';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { Txt } from '@/components/primitives/Txt';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useCategory } from '@/hooks/useCategory';
import { t, tr } from '@/i18n';
import { medianLegend, nibudReference, thisPeriodDays, visits } from '@/i18n/compose';
import { formatCents } from '@/lib/money';

// prototype/parts/4-insights-settings.html:35-51 `Screen/InsightsCategory`.
export function InsightsCategory({ categoryKey }: { categoryKey: string }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color, space } = useTheme();
  const { data: model } = useCategory(categoryKey);

  if (!model) return null;

  const cat = categoryColor(categoryKey);

  return (
    <View testID="screen-insights-category" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('inzicht', lang), onPress: () => router.back() }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{model.label}</Txt>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, minHeight: 32 }}>
          <MoneyText cents={model.spentCents} size="l" whole />
          <Txt style="meta" color={color['ink-2']}>{thisPeriodDays(model.cycle.elapsed, model.cycle.days, lang)}</Txt>
        </View>

        <CycleBars
          values={model.series}
          max={model.seriesMax}
          currentIndex={model.series.length - 1}
          currentColor={cat}
          // 1-head.html .bars12 i.cur: the groceries bar ends on --cat-boodschappen-deep; no other category
          // has a chart in the prototype, so theirs stays a flat bar in their own colour.
          currentColorEnd={categoryKey === 'boodschappen' ? categoryColor('boodschappen-deep') : undefined}
          median={model.medianCents != null ? model.medianCents / 100 : undefined}
          reference={model.referenceCents != null ? { value: model.referenceCents / 100, label: nibudReference(formatCents(model.referenceCents, { whole: true }), lang) } : undefined}
        />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
          <Txt style="small" color={color['ink-2']}>{tr(model.axisStartNl, lang)}</Txt>
          <Txt style="small" color={color['ink-2']}>{tr(model.axisEndNl, lang)}</Txt>
        </View>
        {model.medianCents != null && model.referenceCents != null && (
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{demo ? t('doorgetrokken-lijn-jouw-mediaan-eur-540-gestippe', lang) : medianLegend(formatCents(model.medianCents, { whole: true }), formatCents(model.referenceCents, { whole: true }), lang)}</Txt>
        )}

        <SectionHeader title={t('winkels-deze-periode', lang)} />
        <List card>
          {model.stores.map((s) => (
            <ListRow key={s.name} title={s.name} sub={visits(s.visits, lang)} right={<MoneyText cents={s.cents} size="m" />} />
          ))}
        </List>
      </ScrollView>
    </View>
  );
}
