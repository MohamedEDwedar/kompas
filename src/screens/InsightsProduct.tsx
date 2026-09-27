import { useMemo } from 'react';
import { useRouter } from 'expo-router';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { LtrText } from '@/components/primitives/LtrText';
import { Press } from '@/components/primitives/Pressable';
import { MoneyText } from '@/components/MoneyText';
import { Chip } from '@/components/Chip';
import { Card } from '@/components/Card';
import { KvRow } from '@/components/KvRow';
import { SectionHeader } from '@/components/SectionHeader';
import { Sparkline } from '@/components/charts/Sparkline';
import { BarPair } from '@/components/charts/BarPair';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useProduct } from '@/hooks/useProduct';
import { t } from '@/i18n';

// The sparkline's own coordinate system, hand-tuned in the prototype (7b-extra-js.html:40's literal
// `spark(series, 340, 60, ...)`) to exactly fill this card's content width (412px phone − 2×20px
// .scroll padding − 2×16px card padding = 340px) — not a fluid `width:100%`, ruling 0.
const SPARK_WIDTH = 340;
const SPARK_HEIGHT = 60;
// "Kiloprijs nu" (index 2) is the one pattern row the prototype renders as an amount (MoneyText via
// kiloprijsNuCents), not the plain translated string every other row's pattern[i][1] already is.
const KILOPRIJS_NU_INDEX = 2;

export function InsightsProduct({ sub, product }: { sub: string; product: string }) {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const { openSheet } = useOverlay();
  const { data: m } = useProduct(sub, product);

  const back = useMemo(() => ({ label: m?.sub ?? '', onPress: () => router.back() }), [m?.sub, router]);

  if (!m) return null;

  return (
    <View testID="screen-insights-product" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={back} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, minHeight: 32, marginTop: 4 }}>
          <Txt style="title">{m.name}</Txt>
          <Chip label={m.sub} variant="category" categoryKey="boodschappen" sm />
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, minHeight: 32 }}>
          <MoneyText cents={m.cents} size="l" />
          <Chip label={m.delta} variant="status" status="fine" sm />
        </View>

        <Card padded={false} style={{ marginTop: 16, paddingVertical: 14, paddingHorizontal: 16 }}>
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('per-periode-12-periodes', lang)}</Txt>
          <Sparkline points={m.series} width={SPARK_WIDTH} height={SPARK_HEIGHT} color={categoryColor('boodschappen')} />
        </Card>

        <SectionHeader title={t('patroon', lang)} />
        <Card>
          {m.pattern.map(([k, v], i) => (
            <KvRow
              key={k}
              minHeight={44}
              // `.kv .k` (ink-2, KvRow's own key colour) and a `.t-meta` value in ink.
              k={k}
              v={i === KILOPRIJS_NU_INDEX ? <MoneyText cents={m.kiloprijsNuCents} size="m" /> : <Txt style="meta">{v}</Txt>}
            />
          ))}
        </Card>

        <SectionHeader title={t('per-winkel', lang)} />
        <Card>
          {m.stores.map((s, i) => (
            <BarPair
              key={s.name}
              divider={i > 0}
              label={s.name}
              color={categoryColor(s.colorKey)}
              actualFraction={s.fraction}
              amount={
                // `.barpair .amt`: 14/20 ink-2, the price bold in ink.
                <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
                  <LtrText weight="600" textStyle={{ fontSize: 14, lineHeight: 20 }}>{s.perKg}</LtrText>
                  <Txt color={color['ink-2']} textStyle={{ fontSize: 14, lineHeight: 20 }}>{' /kg'}</Txt>
                </View>
              }
            />
          ))}
        </Card>

        {/* prototype/parts/1-head.html:237,240 `.btn`/`.btn.text`: font stays 16/24 (only colour/weight/
            padding change for the text variant) — Press + Txt at the body default, never Button variant
            "text" (fixed 48px row, controller ruling 4). */}
        <Press onPress={() => openSheet('item-edit')} style={{ alignSelf: 'flex-start', marginTop: 20 }}>
          <Txt weight="500" color={color.brand}>{t('product-of-subcategorie-corrigeren', lang)}</Txt>
        </Press>
      </ScrollView>
    </View>
  );
}
