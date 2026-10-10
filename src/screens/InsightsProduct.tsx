import { goBack } from '@/navigation/goBack';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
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
  const openSheet = useOverlay((s) => s.openSheet);
  const demo = useSession((s) => s.demo);
  const { data: m } = useProduct(sub, product);

  const back = useMemo(() => ({ label: m?.sub ?? '', onPress: () => goBack(router, `/shopping/products/${sub}`) }), [m?.sub, sub, router]);

  if (!m) return null;

  return (
    <View testID="screen-insights-product" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={back} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        {/* `.kv{align-items:baseline}`: each sm chip sits on its row's text baseline — 10 px below the title row's
            top and 11 px below the amount row's (measured in the prototype; react-native-web does not align a
            chip View to a text baseline, so the offsets are set directly). */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, minHeight: 32, marginTop: 4 }}>
          <Txt style="title">{m.name}</Txt>
          <View testID="product-sub-chip" style={{ marginTop: 10 }}><Chip label={m.sub} variant="category" categoryKey={CATEGORY_KEY.groceries} sm /></View>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, minHeight: 32 }}>
          <MoneyText cents={m.cents} size="l" />
          <View testID="product-delta-chip" style={{ marginTop: 11 }}><Chip label={m.delta} variant="status" status="fine" sm /></View>
        </View>

        <Card padded={false} style={{ marginTop: 16, paddingVertical: 14, paddingHorizontal: 16 }}>
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginBottom: 6 }}>{t('per-period-12-periods', lang)}</Txt>
          <Sparkline points={m.series} width={SPARK_WIDTH} height={SPARK_HEIGHT} color={categoryColor(CATEGORY_KEY.groceries)} />
        </Card>

        <SectionHeader title={t('pattern', lang)} />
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

        <SectionHeader title={t('per-shop', lang)} />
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

        {/* prototype/parts/1-head.html `.btn`/`.btn.text`: font stays 16/24 in a 48 px box with the text
            centred (measured: the button is 48 tall, its text 12 px below the top) — Press + Txt at the body
            default rather than Button variant "text" (controller ruling 4). */}
        <Press testID="product-correct" onPress={() => openSheet('item-edit', !demo && m.latestItem ? { itemId: m.latestItem.id, receiptId: m.latestItem.receiptId, name: m.latestItem.name, priceCents: m.latestItem.priceCents, product: m.latestItem.product } : undefined)} style={{ alignSelf: 'flex-start', marginTop: 20, minHeight: 48, justifyContent: 'center' }}>
          <Txt weight="500" color={color.brand}>{t('correct-product-or-subcategory', lang)}</Txt>
        </Press>
      </ScrollView>
    </View>
  );
}
