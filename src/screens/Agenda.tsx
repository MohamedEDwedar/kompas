import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ScrollView, View, type SectionListRenderItem } from 'react-native';
import { TabSectionList } from '@/components/TabScreen';
import { SectionHeader } from '@/components/SectionHeader';
import { EmptyState } from '@/components/EmptyState';
import { Chip } from '@/components/Chip';
import { Txt } from '@/components/primitives/Txt';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { t } from '@/i18n';
import { useAgenda, useAgendaWrites } from '@/hooks/useAgenda';
import { useTranslateMissing } from '@/hooks/useTranslateMissing';
import type { AgendaRow, AgendaSection } from '@/hooks/agendaRows';
import type { AgendaFilter } from '@/engine/agenda';
import { paymentRoute } from '@/navigation/paymentRoute';
import { AgendaRowView } from './AgendaRowView';

// prototype Screen/Agenda, -Empty, -Shared (areas/agenda-screens.html; spec 2026-10-05 §4): one list grouped by day, with filters.
// A to-do ends in a tick; a payment opens its fixed cost or outstanding item; an appointment and a to-do open the detail sheet;
// a shared or private typed to-do opens its sharing sheet first, as the old Todo did.
const FILTERS: { key: AgendaFilter; label: string }[] = [
  { key: 'all', label: 'all' }, { key: 'appointments', label: 'appointments' }, { key: 'todos', label: 'to-dos' }, { key: 'payments', label: 'payments' },
];
const FIRST_RENDER = 20;
const filterOf = (p?: string): AgendaFilter => FILTERS.find((f) => f.key === p)?.key ?? 'all';
type Section = AgendaSection & { data: AgendaRow[] };

export function Agenda() {
  const router = useRouter();
  const params = useLocalSearchParams<{ filter?: string; item?: string }>();
  const lang = useSession((s) => s.lang);
  const state = useSession((s) => s.state);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const openSheet = useOverlay((s) => s.openSheet);
  // The writes object is new each render; the rows' callbacks read the latest through a ref so they stay stable.
  const w = useAgendaWrites();
  const writes = useRef(w);
  writes.current = w;
  const [filter, setFilter] = useState<AgendaFilter>(filterOf(params.filter));
  const data = useAgenda(filter);
  useTranslateMissing(data?.missing);

  // A link (`/agenda?filter=todos`) can arrive while the screen is mounted: the filter follows it, then the param is cleared
  // (as `item` is) so the same link can switch the filter again after the owner picked another chip.
  const linkFilter = params.filter;
  useEffect(() => {
    if (!linkFilter) return;
    setFilter(filterOf(linkFilter));
    router.setParams({ filter: undefined });
  }, [linkFilter, router]);
  // `?item=<id>` (an alert's tap) opens that item's detail, then clears the param so a later tap on the same item sets it again.
  const item = params.item;
  useEffect(() => {
    const id = Number(item);
    if (!item || !Number.isInteger(id)) return;
    openSheet('agenda-detail', { id });
    router.setParams({ item: undefined });
  }, [item, openSheet, router]);

  const open = useCallback((r: AgendaRow) => {
    if (r.target) {
      const to = paymentRoute(r.target);
      if (to) router.push(to);
    } else if (r.taskId == null) return;
    else if (r.marker || r.priv) openSheet('share-item', { type: 'task', localId: r.taskId, edit: { sheet: 'agenda-item', props: { id: r.taskId } } });
    else openSheet('agenda-detail', { id: r.taskId });
  }, [router, openSheet]);
  // The demo writes nothing: its ring toggles in screen state, as the prototype's `toggleTodoDone` does.
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const tick = useCallback((r: AgendaRow) => {
    if (r.taskId == null) return;
    if (!demo) return void writes.current.setDone(r.taskId, !r.done);
    setTicked((s) => { const n = new Set(s); if (!n.delete(r.key)) n.add(r.key); return n; });
  }, [demo]);
  const renderItem = useCallback<SectionListRenderItem<AgendaRow, Section>>(({ item, index, section }) => (
    <AgendaRowView r={item} index={index} count={section.rows.length} onOpen={open} onTick={tick} />
  ), [open, tick]);
  const sections = useMemo<Section[]>(() => (data?.sections ?? []).map((s) => ({ ...s, data: demo && ticked.size ? s.rows.map((r) => (ticked.has(r.key) ? { ...r, done: !r.done } : r)) : s.rows })), [data, demo, ticked]);
  const empty = state === 'empty' || !!data?.empty;
  const shown = state === 'empty' ? [] : sections;

  return (
    <TabSectionList<AgendaRow, Section>
      testID={state === 'empty' ? 'screen-agenda-empty' : demo && state === 'shared' ? 'screen-agenda-shared' : 'screen-agenda'}
      title={t('agenda', lang)}
      header={empty ? (
        <EmptyState icon="calendar" text={t('nothing-coming-up-add-an-appointment-or-a-remind', lang)} screen
          action={{ primary: true, label: t('add-an-appointment-or-a-reminder', lang), onPress: () => openSheet('agenda-item', { kind: 'appointment' }) }} />
      ) : (
        // `.chips.scroll-x`: one row, scrolled sideways, never wrapped.
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, marginTop: 4, paddingBottom: 4 }}>
          {FILTERS.map((f) => <Chip key={f.key} variant="filter" pressed={filter === f.key} label={t(f.label, lang)} onPress={() => setFilter(f.key)} />)}
        </ScrollView>
      )}
      sections={shown}
      keyExtractor={(r) => r.key}
      renderItem={renderItem}
      renderSectionHeader={({ section }) => <SectionHeader title={section.title} marginTop={data?.sharing && section.key === shown[0]?.key ? 20 : undefined} />}
      initialNumToRender={FIRST_RENDER}
      maxToRenderPerBatch={FIRST_RENDER}
      windowSize={11}
      ListFooterComponent={(
        <>
          {data && !empty && shown.length === 0 ? <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{t('nothing-on-this-list-yet', lang)}</Txt> : null}
          {data?.pastCount ? <SectionHeader title={t('past', lang)} link={{ label: t('show-past-items', lang), onPress: () => router.push('/agenda/past') }} /> : null}
          {!empty && data?.sharing ? <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{t('only-to-dos-you-typed-are-shared-to-dos-from-you', lang)}</Txt> : null}
        </>
      )}
    />
  );
}
