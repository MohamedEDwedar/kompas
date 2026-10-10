import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Table, type Cell } from '@/components/Table';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useApplyProposal, useProposal, useProposalProse } from '@/hooks/useProposal';
import { t } from '@/i18n';
import { useActionToast } from '@/hooks/useActionToast';

// prototype/parts/3-scan-plan.html:183-198 Screen/PlanProposal.
export function PlanProposal() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  // Outside demo these actions store nothing yet: the toast says so instead of claiming a result.
  const showToast = useActionToast();
  const plainToast = useOverlay((s) => s.showToast);
  const demo = useSession((s) => s.demo);
  const { data: model } = useProposal();
  // Phase 8: the model's paragraph replaces the generator's template once it arrives.
  const { data: prose } = useProposalProse(model);
  const apply = useApplyProposal();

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
    { text: t('total', lang), weight: '500' },
    { text: model.totalCurrent },
    { text: model.totalProposed, tone: 'edit' },
    { text: model.totalDelta },
  ]);

  return (
    <View testID="screen-plan-proposal" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('budgets', lang), onPress: () => goBack(router, '/plan/budgets') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('budget-suggestion', lang)}</Txt>
        {(prose ?? model.narration) && <Txt style="body" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{prose ?? model.narration}</Txt>}

        <Card style={{ marginTop: 20, paddingTop: 10, paddingHorizontal: 16, paddingBottom: 8 }}>
          <Table head={[t('category', lang), t('current', lang), t('proposal', lang), t('difference', lang)]} rows={rows} />
        </Card>

        <View style={{ flexDirection: 'row', gap: 12, marginTop: 16 }}>
          <View style={{ flex: 1 }}>
            <Button
              label={t('apply', lang)}
              variant="primary"
              onPress={async () => {
                // Outside demo the proposal is written first; nothing applies without this tap (§11.7).
                if (!demo && model.changes) {
                  if (apply.isPending) return;
                  await apply.mutateAsync(model.changes);
                  router.push('/plan/budgets');
                  return plainToast(t('proposal-applied', lang));
                }
                router.push('/plan/budgets');
                showToast(t('proposal-applied', lang));
              }}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button label={t('not-now', lang)} variant="secondary" onPress={() => router.back()} />
          </View>
        </View>
      </ScrollView>
    </View>
  );
}
