import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Table, type Cell } from '@/components/Table';
import { PaceRuler } from '@/components/PaceRuler';
import { Press } from '@/components/primitives/Pressable';
import { useOverlay } from '@/state/overlay';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useBudgets } from '@/hooks/useBudgets';
import { t } from '@/i18n';

// prototype/parts/3-scan-plan.html:172-179 Screen/PlanBudgets.
export function PlanBudgets() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const { data: model } = useBudgets();
  const openSheet = useOverlay((s) => s.openSheet);

  if (!model) return null;

  const rows: Cell[][] = model.rows.map((r) => [
    { text: r.label },
    { text: r.nibud, tone: 'ink-2' },
    { text: r.median },
    { text: r.limit, tone: 'edit' },
  ]);
  const rulers = model.rows.map((r) => (
    <PaceRuler
      key={r.key}
      compact
      categoryKey={r.key}
      label={r.label}
      spentCents={r.spentCents}
      limitCents={r.limitCents}
      status={r.status}
      elapsed={model.elapsed}
      onPress={() => router.push(`/insights/category/${r.key}`)}
    />
  ));

  return (
    <View testID="screen-plan-budgets" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('plan', lang), onPress: () => goBack(router, '/plan') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('budgets', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']}>{model.total}</Txt>
        {/* 3-scan-plan.html: `<button class="link body">` under the meta → Sheet/NibudProfile (§5.11, decision #7). */}
        <Press onPress={() => openSheet('nibud', { ...model.profile })} style={{ marginTop: 8, alignSelf: 'flex-start' }}>
          <Txt weight="500" color={color.brand} textStyle={{ fontSize: 16, lineHeight: 24 }}>{model.nibudLine}</Txt>
        </Press>

        <View style={{ flexDirection: 'row', gap: 12, marginTop: 16 }}>
          <View style={{ flex: 1 }}>
            <Button label={t('make-a-proposal', lang)} variant="secondary" onPress={() => router.push('/plan/proposal')} />
          </View>
          <View style={{ flex: 1 }}>
            <Button label={t('what-if', lang)} variant="secondary" onPress={() => router.push('/plan/what-if')} />
          </View>
        </View>

        <Card style={{ marginTop: 20, paddingTop: 10, paddingHorizontal: 16, paddingBottom: 8 }}>
          <Table
            head={[t('category', lang), t('nibud', lang), t('your-median', lang), t('limit', lang)]}
            rows={rows}
            rulers={rulers}
            onRowPress={(i) => {
              const r = model.rows[i];
              openSheet('budget', { categoryId: r.categoryId, label: r.label, referenceCents: r.referenceCents, medianCents: r.medianCents, limitCents: r.limitCents });
            }}
          />
        </Card>
      </ScrollView>
    </View>
  );
}
