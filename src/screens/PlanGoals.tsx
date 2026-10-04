import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { LtrText } from '@/components/primitives/LtrText';
import { SectionHeader } from '@/components/SectionHeader';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { ProgressBar } from '@/components/charts/ProgressBar';
import { PrivateChip, SharedMarker } from '@/components/SharedMarker';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useGoals } from '@/hooks/useGoals';
import { t } from '@/i18n';
import { formatCents } from '@/lib/money';

// prototype/parts/3-scan-plan.html:155-167 Screen/PlanGoals.
export function PlanGoals() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const { color, category, radius, space } = useTheme();
  const openSheet = useOverlay((s) => s.openSheet);
  const { data: model } = useGoals();

  if (!model) return null;

  return (
    <View testID={`screen-plan-goals${demo && state === 'shared' ? '-shared' : ''}`} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('plan', lang), onPress: () => goBack(router, '/plan') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('savings-goals', lang)}</Txt>

        {model.buffer && (
          <>
            <SectionHeader title={model.buffer.label} link={{ label: t(model.buffer.marker || model.buffer.priv ? 'shared' : 'edit', lang), onPress: () => {
              const edit = { sheet: 'goal' as const, props: demo || !model.buffer?.edit ? undefined : { edit: model.buffer.edit } };
              if (model.buffer?.marker || model.buffer?.priv) openSheet('share-item', { type: 'goal', localId: model.buffer.id, edit });
              else openSheet(edit.sheet, edit.props);
            } }} />
            {/* valueText and meta are already separately composed by the hook (buildGoals) — rendered
                as-is, not recombined. */}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <LtrText style="amount-l">{model.buffer.valueText}</LtrText>
              <Txt style="meta" color={color['ink-2']}>{model.buffer.meta}</Txt>
            </View>
            <ProgressBar fraction={model.buffer.pct / 100} color={category.sparen} />
            <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{model.buffer.note}</Txt>
            {model.buffer.marker ? <View style={{ marginTop: 6, alignItems: 'flex-start' }}><SharedMarker m={model.buffer.marker} /></View> : null}
            {model.sharedWith ? <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{t('only-the-goal-its-target-and-its-amounts-are-sha', lang)}</Txt> : null}
            {model.standingOrder === false ? null : (
              <View style={{ backgroundColor: color.sheet, borderRadius: radius.input, paddingHorizontal: 14, paddingVertical: 12, marginTop: 20 }}>
                <Txt style="meta" color={color['ink-2']} textStyle={{ fontSize: 14, lineHeight: 20 }}>
                  {t('set-up-a-standing-order-in-the-abn-amro-app-on-t', lang)}
                </Txt>
              </View>
            )}
          </>
        )}

        <SectionHeader title={t('after-buffer', lang)} />
        <List card>
          {model.afterBuffer.map((g) => (
            <ListRow key={g.id} two={!!g.marker} title={g.label} sub={g.sub} value={formatCents(g.valueCents, { lang, whole: true })} chevron
              chips={g.priv ? [{ label: t('private', lang), icon: 'lock' }] : undefined} after={g.marker ? <SharedMarker m={g.marker} /> : undefined}
              onPress={g.marker || g.priv ? () => openSheet('share-item', { type: 'goal', localId: g.id, edit: g.edit ? { sheet: 'goal', props: { edit: g.edit } } : undefined }) : undefined} />
          ))}
        </List>
      </ScrollView>
    </View>
  );
}
