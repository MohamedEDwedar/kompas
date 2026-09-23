import { useRouter } from 'expo-router';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Table, type Cell } from '@/components/Table';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useProposal } from '@/hooks/useProposal';
import { t } from '@/i18n';
import { useActionToast } from '@/hooks/useActionToast';

// prototype/parts/3-scan-plan.html:183-198 Screen/PlanProposal.
export function PlanProposal() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  // Outside demo these actions store nothing yet: the toast says so instead of claiming a result.
  const showToast = useActionToast();
  const { data: model } = useProposal();

  if (!model) return null;

  const rows: Cell[][] = model.rows.map((r) => [
    { text: r.label, sub: r.sub },
    { text: r.current },
    { text: r.proposed, tone: 'edit' },
    { text: r.delta.text, tone: r.delta.tone },
  ]);
  // prototype/parts/3-scan-plan.html:196 — weight 500, not Compare's 600 (controller ruling AB notes
  // this prototype inconsistency).
  rows.push([
    { text: t('totaal', lang), weight: '500' },
    { text: model.totalCurrent },
    { text: model.totalProposed, tone: 'edit' },
    { text: model.totalDelta },
  ]);

  return (
    <View testID="screen-plan-proposal" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('budgetten', lang), onPress: () => router.back() }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('voorstel', lang)}</Txt>
        {model.narration && <Txt style="body" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{model.narration}</Txt>}

        <Card style={{ marginTop: 20, paddingTop: 10, paddingHorizontal: 16, paddingBottom: 8 }}>
          <Table head={[t('categorie', lang), t('huidig', lang), t('voorstel', lang), t('verschil', lang)]} rows={rows} />
        </Card>

        <View style={{ flexDirection: 'row', gap: 12, marginTop: 16 }}>
          <View style={{ flex: 1 }}>
            <Button
              label={t('toepassen', lang)}
              variant="primary"
              onPress={() => {
                router.push('/plan/budgets');
                showToast(t('voorstel-toegepast', lang));
              }}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button label={t('niet-nu', lang)} variant="secondary" onPress={() => router.back()} />
          </View>
        </View>
      </ScrollView>
    </View>
  );
}
