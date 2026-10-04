import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { LtrText } from '@/components/primitives/LtrText';
import { Press } from '@/components/primitives/Pressable';
import { Chip } from '@/components/Chip';
import { SectionHeader } from '@/components/SectionHeader';
import { List } from '@/components/List';
import { MonthStrip } from '@/components/charts/MonthStrip';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useProvisions, type ProvisionModelRow } from '@/hooks/useProvisions';
import { t } from '@/i18n';

// prototype/parts/3-scan-plan.html:141,146,148 — only Vakantie (id 1) and APK & onderhoud (id 3)
// carry `onclick="openSheet('sh-provision')"`; Eigen risico (id 2) and the income row have none.
const PRESSABLE_IDS = new Set([1, 3]);

export function PlanProvisions() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color, space, size } = useTheme();
  const openSheet = useOverlay((s) => s.openSheet);
  const { data: model } = useProvisions();

  if (!model) return null;

  function row(r: ProvisionModelRow) {
    // Demo: only the prototype's two wired rows; real (Phase 2): every potje opens its own sheet.
    const onPress = demo ? (PRESSABLE_IDS.has(r.id) ? () => openSheet('provision') : undefined) : r.edit ? () => openSheet('provision', { edit: r.edit }) : undefined;
    const body = (
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: size['row-2'], paddingVertical: 8, width: '100%' }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt weight="500" numberOfLines={1}>{r.label}</Txt>
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{r.meta}</Txt>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <LtrText style="amount">{r.amountText}</LtrText>
          {r.coveredLabel && <Chip label={r.coveredLabel} variant="status" status={r.covered ? 'fine' : 'tight'} sm />}
        </View>
      </View>
    );
    return onPress ? <Press key={r.id} onPress={onPress} style={{ width: '100%' }}>{body}</Press> : <View key={r.id}>{body}</View>;
  }

  return (
    <View testID="screen-plan-provisions" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('plan', lang), onPress: () => goBack(router, '/plan') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('provisions-calendar', lang)}</Txt>
        <Txt style="meta" color={color['ink-2']}>{model.meta}</Txt>

        <MonthStrip months={model.months} />

        <SectionHeader title={t('events', lang)} />
        <List card>{model.rows.map(row)}</List>
      </ScrollView>
    </View>
  );
}
