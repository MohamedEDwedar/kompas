import { useRouter } from 'expo-router';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { Press } from '@/components/primitives/Pressable';
import { MoneyText } from '@/components/MoneyText';
import { SectionHeader } from '@/components/SectionHeader';
import { List } from '@/components/List';
import { useTheme, statusColor } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useFixed, type FixedRow } from '@/hooks/useFixed';
import { t } from '@/i18n';

// prototype/parts/3-scan-plan.html:108-133 Screen/PlanFixed. Only the Huur row carries
// `onclick="go('plan-fixed-detail')"` in the prototype (line 115) — the other 9 rows are plain,
// unpressed `<button>`s (no onclick at all). Huur is fixture.ts's commitment id 1; routes.json's own
// stable slug for it is `/plan/fixed/demo-huur` (gen-routes.mjs), which is what this pushes to rather
// than `/plan/fixed/1` so the visual gate's route and this row's real navigation match.
function FixedRowItem({ row, onPress }: { row: FixedRow; onPress?: () => void }) {
  const { color, size } = useTheme();
  const statusTextColor = row.status.tone === 'tight' ? statusColor('tight').fg : color['ink-2'];
  const body = (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: size['row-2'], paddingVertical: 8, width: '100%' }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt weight="500" numberOfLines={1}>{row.label}</Txt>
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{row.cadenceLabel}</Txt>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <MoneyText cents={row.amountCents} size="m" />
        <Txt style="meta" color={statusTextColor} textStyle={{ marginTop: 2 }}>{row.status.text}</Txt>
      </View>
    </View>
  );
  return onPress ? <Press onPress={onPress} style={{ width: '100%' }}>{body}</Press> : body;
}

export function PlanFixed() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  const { data: model } = useFixed();

  if (!model) return null;

  return (
    <View testID="screen-plan-fixed" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('plan', lang), onPress: () => router.back() }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('vaste-lasten', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']}>{model.summary}</Txt>

        {model.groups.map((g) => (
          <View key={g.categoryKey}>
            <SectionHeader title={g.title} />
            <List card>
              {g.rows.map((r) => (
                <FixedRowItem key={r.id} row={r} onPress={r.id === 1 ? () => router.push('/plan/fixed/demo-huur') : undefined} />
              ))}
            </List>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
