import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { Press } from '@/components/primitives/Pressable';
import { MoneyText } from '@/components/MoneyText';
import { SectionHeader } from '@/components/SectionHeader';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { EmptyState } from '@/components/EmptyState';
import { textEnd } from '@/components/Table';
import { Chip } from '@/components/Chip';
import { YourShareMarker } from '@/components/SharedMarker';
import { useTheme, statusColor, categoryColor } from '@/lib/theme';
import type { IconName } from '@/components/icons.gen';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { Button } from '@/components/Button';
import { useFixed, type FixedRow } from '@/hooks/useFixed';
import { t } from '@/i18n';
import { endingSummary } from '@/i18n/compose';

// prototype/parts/3-scan-plan.html:100-133 Screen/PlanFixed: the header's "Add" opens the fixed-cost sheet (a new one). The prototype wires only the Huur row
// (`onclick="go('plan-fixed-detail')"`, line 115) because it has only Huur's detail screen; the app has a
// detail for every commitment, so every row opens `/plan/fixed/<id>` (final-review M6 — a real db's rows
// must not be inert). `/plan/fixed/demo-huur` stays as the visual gate's stable alias for id 1 in
// app/(tabs)/plan/fixed/[id].tsx.
function FixedRowItem({ row, onPress }: { row: FixedRow; onPress?: () => void }) {
  const { color, size } = useTheme();
  const lang = useSession((s) => s.lang);
  const statusTextColor = row.status.tone === 'tight' ? statusColor('tight').fg : color['ink-2'];
  const body = (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: size['row-2'], paddingVertical: 8, width: '100%' }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt weight="500" numberOfLines={1}>{row.label}</Txt>
        {row.share
          ? <YourShareMarker name={row.share.name} hue={row.share.hue} cents={row.share.cents} others={row.share.others} />
          : <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{row.cadenceLabel}</Txt>}
      </View>
      {/* As in DueRow: at large text the name keeps its part of the row, and this text wraps at the end edge. */}
      <View testID="fixed-row-end" style={{ alignItems: 'flex-end', flexShrink: 1, maxWidth: '55%' }}>
        <MoneyText cents={row.amountCents} size="m" />
        <Txt style="meta" color={statusTextColor} textStyle={{ textAlign: textEnd(lang) }}>{row.status.text}</Txt>
      </View>
    </View>
  );
  return onPress ? <Press onPress={onPress} style={{ width: '100%' }}>{body}</Press> : body;
}

type Filter = 'all' | 'ending' | 'yearly';
const filterOf = (v: string | undefined): Filter => (v === 'ending' || v === 'yearly' ? v : 'all');

// What a fixed cost is, for its tile in the end-date list.
const TYPE_ICON: Record<string, IconName> = { energy: 'zap', phone: 'chat', internet: 'wifi', insurance: 'shield', health_insurance: 'shield', rent: 'bank', subscription: 'repeat' };

export function PlanFixed() {
  const router = useRouter();
  const params = useLocalSearchParams<{ filter?: string }>();
  const [filter, setFilter] = useState<Filter>(filterOf(params.filter));
  const lang = useSession((s) => s.lang);
  const demoShared = useSession((s) => s.demo && s.state === 'shared');
  const { color, space } = useTheme();
  const { data: model } = useFixed();
  const openSheet = useOverlay((s) => s.openSheet);

  if (!model) return null;

  const open = (r: FixedRow) => router.push(`/plan/fixed/${r.id}`);
  const noYearly = filter === 'yearly' && model.yearly.length === 0; // also where the address of the old page leads: it says so, and names no amount
  return (
    <View testID={`screen-plan-fixed${filter !== 'all' ? `-${filter}` : demoShared ? '-shared' : ''}`} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={filter !== 'all' ? { label: t('fixed-costs', lang), onPress: () => setFilter('all') } : { label: t('plan', lang), onPress: () => goBack(router, '/plan') }} right={<Button label={t('add', lang)} variant="text" onPress={() => openSheet('candidate')} />} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('fixed-costs', lang)}</Txt>
        {!noYearly && <Txt style="meta" color={color['ink-2']}>{filter === 'ending' ? endingSummary(model.ending.length, model.ending.filter((r) => r.status.text).length, lang) : filter === 'yearly' ? model.yearlySummary : model.summary}</Txt>}
        {/* prototype: FilterChips — All / With an end date (what the Contracts screen was) / Yearly and quarterly (what Yearly fixed costs was) */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
          <Chip label={t('all', lang)} variant="filter" pressed={filter === 'all'} onPress={() => setFilter('all')} />
          <Chip label={t('with-an-end-date', lang)} variant="filter" pressed={filter === 'ending'} onPress={() => setFilter('ending')} />
          <Chip label={t('yearly-and-quarterly', lang)} variant="filter" pressed={filter === 'yearly'} onPress={() => setFilter('yearly')} />
        </View>

        {filter === 'ending' ? (
          <View style={{ marginTop: 16 }}><List card>
            {model.ending.map((r) => (
              <ListRow key={r.id} two title={r.label} sub={r.cadenceLabel} chip={r.status.text ? { label: r.status.text, status: 'tight' } : undefined}
                tile={{ icon: TYPE_ICON[r.type ?? ''] ?? 'file', color: categoryColor(r.categoryKey ?? 'contracten') }} chevron onPress={() => open(r)} />
            ))}
          </List></View>
        ) : noYearly ? (
          <View testID="fixed-yearly-empty"><EmptyState icon="calendar" text={t('nothing-yet', lang)} action={{ label: t('add', lang), onPress: () => openSheet('candidate') }} /></View>
        ) : filter === 'yearly' ? (
          <View style={{ marginTop: 16 }}><List card>
            {model.yearly.map((r) => <FixedRowItem key={r.id} row={r} onPress={() => open(r)} />)}
          </List></View>
        ) : model.groups.map((g) => (
          <View key={g.categoryKey}>
            <SectionHeader title={g.title} />
            <List card>
              {g.rows.map((r) => (
                <FixedRowItem key={r.id} row={r} onPress={() => open(r)} />
              ))}
            </List>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
