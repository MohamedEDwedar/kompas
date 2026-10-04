import { goBack } from '@/navigation/goBack';
import { useMemo, useState } from 'react';
import { useRouter } from 'expo-router';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { Segmented } from '@/components/Segmented';
import { Card } from '@/components/Card';
import { Table, type Cell } from '@/components/Table';
import { SectionHeader } from '@/components/SectionHeader';
import { Narration } from '@/components/Narration';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useCompare, type CompareMode } from '@/hooks/useCompare';
import { useNarration } from '@/hooks/useNarration';
import { t } from '@/i18n';

const MODES: CompareMode[] = ['previous', 'year', 'median'];

export function InsightsCompare() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { data: narration } = useNarration();
  const { color, space } = useTheme();
  const [modeIndex, setModeIndex] = useState(0);
  const { data: m } = useCompare(MODES[modeIndex]);

  const back = useMemo(() => ({ label: t('insights', lang), onPress: () => goBack(router, '/insights') }), [lang, router]);

  if (!m) return null;

  const rows: Cell[][] = m.rows.map((r) => [{ text: r.label }, { text: r.current }, { text: r.previous, tone: 'ink-2' }, { text: r.delta.text, tone: r.delta.tone }]);
  // prototype/parts/7b-extra-js.html:52 — only the Totaal row's label cell is bold (weight 600); the
  // amount/delta cells next to it are plain weight (controller ruling AB).
  rows.push([
    { text: t('total', lang), weight: '600' },
    { text: m.totals.a },
    { text: m.totals.b, tone: 'ink-2' },
    { text: m.totals.delta.text, tone: m.totals.delta.tone },
  ]);

  return (
    <View testID="screen-insights-compare" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={back} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('compare-periods', lang)}</Txt>

        <View style={{ marginTop: 12 }}>
          <Segmented options={[t('previous-period', lang), t('same-month-last-year-2', lang), t('median-6', lang)]} value={modeIndex} onChange={setModeIndex} />
        </View>

        <Card padded={false} style={{ marginTop: 16, paddingTop: 10, paddingHorizontal: 16, paddingBottom: 8 }}>
          <Table head={[t('category', lang), m.currentRangeLabel, m.previousRangeLabel, t('difference', lang)]} rows={rows} />
        </Card>

        <SectionHeader title={t('where-did-the-money-go', lang)} />
        {/* The demo keeps the prototype's paragraph; real data shows the model's checked narration (Phase 8). */}
        {demo ? (
          <Narration toolChip={t('looked-up-period-summary-movers-patterns', lang)} text={t('your-variable-spending-was-eur-642-eur-120-more--2', lang)} fontSize={16} />
        ) : narration ? (
          <Narration toolChip={narration.chip} text={narration.text} fontSize={16} />
        ) : (
          <Txt style="meta" color={color['ink-2']}>{t('nothing-yet', lang)}</Txt>
        )}
      </ScrollView>
    </View>
  );
}
