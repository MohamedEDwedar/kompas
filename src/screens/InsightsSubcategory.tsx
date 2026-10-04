import { goBack } from '@/navigation/goBack';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useMemo } from 'react';
import { useRouter } from 'expo-router';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { MoneyText } from '@/components/MoneyText';
import { Chip } from '@/components/Chip';
import { SectionHeader } from '@/components/SectionHeader';
import { List } from '@/components/List';
import { RankedRow } from '@/components/RankedRow';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useSubcategory } from '@/hooks/useSubcategory';
import { t } from '@/i18n';
import { boughtTimes } from '@/i18n/compose';

export function InsightsSubcategory({ sub }: { sub: string }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color, space } = useTheme();
  const { data: m } = useSubcategory(sub);

  const back = useMemo(() => ({ label: t('groceries', lang), onPress: () => goBack(router, '/insights/groceries') }), [lang, router]);

  if (!m) return null;

  return (
    <View testID="screen-insights-subcategory" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={back} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, minHeight: 32, marginTop: 4 }}>
          <Txt style="title">{m.sub}</Txt>
          <Txt style="meta" color={color['ink-2']}>{m.rangeLabel}</Txt>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, minHeight: 32 }}>
          <MoneyText cents={m.amountCents} size="l" />
          <Txt style="meta" color={color['ink-2']}>{m.metaLabel}</Txt>
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
          <Chip label={m.deltaChip} variant="status" status="fine" sm />
          {m.medianChip && <Chip label={m.medianChip} sm />}
        </View>

        <SectionHeader title={t('products', lang)} />
        <List card>
          {m.products.map((p) => (
            <RankedRow
              key={p.slug}
              name={p.name}
              avatarInitials={p.initials}
              avatarKey={CATEGORY_KEY.groceries}
              sub={boughtTimes(p.buys, lang)}
              amountCents={p.cents}
              delta={{ text: p.delta, tone: p.trend === 'up' ? 'tight' : p.trend === 'down' ? 'fine' : 'ink-2' }}
              onPress={() => router.push(`/insights/groceries/${sub}/${p.slug}`)}
            />
          ))}
        </List>
        {/* The bananas example is the demo's own product merge. */}
        {demo && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>{t('brand-and-packaging-are-merged-bananas-1-kg-and-', lang)}</Txt>}
      </ScrollView>
    </View>
  );
}
