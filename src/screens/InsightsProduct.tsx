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
          {/* Deviation (ruling 0): the prototype's own spark() call passes 'var(--cat-boodschappen)'
              (7b-extra-js.html:40), but the chained .replace('class="spark"', 'class="spark" style=...')
              that forces full width inserts a SECOND style attribute on the same <svg> — the browser
              keeps only the first (width:100%;height:60px) and silently drops the `--c` custom property,
              so .spark's CSS default (`color:var(--c,var(--color-brand))`) wins and it renders brand
              blue, not boodschappen green. Verified against the live prototype (the polyline's computed
              stroke colour matches theme/tokens.ts's own brand token exactly) and against every
              design/reference language's own insights-product.png, which was captured from that same
              broken output. Reproduced here (color.brand) to match; a real fix belongs in the
              prototype's spark() call, not copied over in application code. */}
          <Sparkline points={m.series} width={SPARK_WIDTH} height={SPARK_HEIGHT} color={color.brand} />
        </Card>

        <SectionHeader title={t('patroon', lang)} />
        <Card>
          {m.pattern.map(([k, v], i) => (
            <KvRow
              key={k}
              minHeight={44}
              k={<Txt style="meta">{k}</Txt>}
              v={i === KILOPRIJS_NU_INDEX ? <MoneyText cents={m.kiloprijsNuCents} size="m" /> : <Txt style="meta" color={color['ink-2']}>{v}</Txt>}
            />
          ))}
        </Card>

        <SectionHeader title={t('per-winkel', lang)} />
        <Card>
          {m.stores.map((s) => (
            <BarPair
              key={s.name}
              label={s.name}
              color={categoryColor(s.colorKey)}
              actualFraction={s.fraction}
              amount={
                <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
                  <LtrText weight="600">{s.perKg}</LtrText>
                  <Txt style="meta" color={color['ink-2']}>{' /kg'}</Txt>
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
