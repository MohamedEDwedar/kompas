import { memo, useCallback } from 'react';
import { useRouter, type Href } from 'expo-router';
import { FlatList, View, type ListRenderItem } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { Press } from '@/components/primitives/Pressable';
import { Card } from '@/components/Card';
import { KvRow } from '@/components/KvRow';
import { MoneyText } from '@/components/MoneyText';
import { EmptyState } from '@/components/EmptyState';
import { ListSlice } from '@/components/List';
import { DueRow } from '@/components/DueRow';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { goBack } from '@/navigation/goBack';
import { paymentRoute } from '@/navigation/paymentRoute';
import { useDue, type DueRowModel } from '@/hooks/useDue';
import { useToday } from '@/hooks/useToday';
import { t } from '@/i18n';
import { taskMeta } from '@/i18n/compose';

const CARD = { h: 16, v: 4, marginTop: 12 }; // `.list.card` 12 px under the card on top
const keyOf = (r: DueRowModel) => r.id;

const Line = memo(function Line({ r, index, count, onOpen }: { r: DueRowModel; index: number; count: number; onOpen: (to: Href) => void }) {
  const lang = useSession((s) => s.lang);
  const to = paymentRoute(r.target);
  return (
    <ListSlice index={index} count={count} card={CARD}>
      <DueRow
        title={r.title}
        when={taskMeta([r.dateLabel, r.kind === 'contract_notice' ? t('notice-deadline', lang) : null])}
        certainty={r.certaintyLabel}
        amount={r.amountText}
        leftAfter={r.leftAfterText}
        short={r.short}
        onPress={to ? () => onOpen(to) : undefined}
      />
    </ListSlice>
  );
});

// prototype Screen/PlanDue, -Short, -Empty (Clarity C6): the payments of the next 60 days with what is left after each (useDue works that out).
// Two months can hold more than a screenful, so the rows are a virtualised list. A pushed page: no + button over its last row.
export function PlanDue() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const { color, space } = useTheme();
  const openSheet = useOverlay((s) => s.openSheet);
  const { data } = useDue();
  const { data: today } = useToday();
  const count = data?.rows.length ?? 0;
  const open = useCallback((to: Href) => router.push(to), [router]);
  const renderItem = useCallback<ListRenderItem<DueRowModel>>(({ item, index }) => <Line r={item} index={index} count={count} onOpen={open} />, [count, open]);

  if (!data) return null;
  const left = data.leftCents ?? (today?.setup ? undefined : today?.hero?.safeCents); // Today's own figure; none without a payday or in its first run

  return (
    <View testID={`screen-plan-due${demo && (state === 'short' || state === 'empty') ? `-${state}` : ''}`} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('plan', lang), onPress: () => goBack(router, '/plan') }} />
      <FlatList
        data={data.rows}
        keyExtractor={keyOf}
        renderItem={renderItem}
        initialNumToRender={14}
        contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}
        ListHeaderComponent={(
          <>
            <Txt style="title" textStyle={{ marginTop: 4 }}>{t('due', lang)}</Txt>
            {count === 0 ? (
              <EmptyState icon="calendar" text={t('nothing-due-soon', lang)} screen action={{ label: t('to-fixed-costs', lang), onPress: () => router.push('/plan/fixed') }} />
            ) : (
              <Press onPress={() => openSheet('explain', { kind: 'due' })} style={{ width: '100%', marginTop: 12 }}>
                <Card padded={false} style={{ paddingTop: 12, paddingHorizontal: 16, paddingBottom: 6 }}>
                  <KvRow bold={t('due-this-period', lang)} k={null} v={<MoneyText cents={data.periodDueCents} size="m" />} />
                  {left != null && <KvRow metaLabel k={t('left-to-spend', lang)} v={<MoneyText cents={left} size="meta" color={color['ink-2']} />} />}
                </Card>
              </Press>
            )}
          </>
        )}
      />
    </View>
  );
}
