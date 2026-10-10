import { memo, useCallback, useMemo, useState } from 'react';
import { useRouter } from 'expo-router';
import type { SectionListRenderItem } from 'react-native';
import { TabSectionList } from '@/components/TabScreen';
import { SectionHeader } from '@/components/SectionHeader';
import { ListSlice } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { EmptyState } from '@/components/EmptyState';
import { Txt } from '@/components/primitives/Txt';
import { AddField } from '@/components/AddField';
import { Chip } from '@/components/Chip';
import { SharedMarker } from '@/components/SharedMarker';
import { useTheme, categoryColor } from '@/lib/theme';
import { useSession, type Lang } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useDoneTasks, useTasks, type TaskChip, type TaskGroupKey, type TaskView } from '@/hooks/useTasks';
import { useTriageSettings } from '@/hooks/useTriageSettings';
import { t } from '@/i18n';
import { tasksDone } from '@/i18n/compose';

// prototype/parts/areas/agenda-screens.html (Screen/Agenda, -Empty, -Shared; mail triage spec 2026-09-27 §5). The Agenda
// root: the open items in groups (useTasks: Amsterdam days, undated by urgency), then "Done (n)" collapsed until its link is
// tapped. A row opens Sheet/Task. Empty: one line, and while the mail check is off the button to Settings → Assistant.
const GROUP_TITLE: Record<TaskGroupKey, string> = { today: 'today-urgent', week: 'this-week', later: 'later', nodate: 'no-date' };
const CHIP_LABEL: Record<TaskChip, string> = { urgent: 'urgent', check: 'is-this-right', changed: 'changed', cancelled: 'cancelled' };
// Plain chips (`.chip.sm`): the status colours mean budget status only (AGENTS.md §3), so Urgent is not `tight`.
const chipsOf = (v: TaskView, lang: Lang) => v.chips.map((c) => ({ label: t(CHIP_LABEL[c], lang) }));

interface TodoSection { key: TaskGroupKey | 'done'; data: TaskView[]; first: boolean }
// The rows mounted before the first layout (Performance A: the list, the done group included, is virtualised).
const FIRST_RENDER = 20;

const TaskRow = memo(function TaskRow({ v, index, count, onOpen }: { v: TaskView; index: number; count: number; onOpen?: (v: TaskView) => void }) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  // A shared to-do's tile takes its author's colour (the frame).
  const tile = { icon: v.kind === 'appointment' ? ('calendar' as const) : ('flag' as const), color: v.marker ? (v.marker.hue === 'brand' ? color.brand : categoryColor(v.marker.hue)) : color.brand };
  const chips = [...chipsOf(v, lang), ...(v.priv ? [{ label: t('private', lang), icon: 'lock' as const }] : [])];
  const after = v.marker ? <SharedMarker m={v.marker} /> : v.mailOnly ? <Chip sm label={t('only-on-this-phone', lang)} /> : undefined;
  return (
    <ListSlice index={index} count={count}>
      {onOpen
        ? <ListRow two autoDir chevron tile={tile} title={v.title} sub={v.meta} chips={chips} after={after} onPress={() => onOpen(v)} />
        : <ListRow two autoDir tile={tile} title={v.title} sub={v.meta} />}
    </ListSlice>
  );
});

export function Todo() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const state = useSession((s) => s.state);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const openSheet = useOverlay((s) => s.openSheet);
  const data = useTasks();
  const triage = useTriageSettings();
  const [doneOpen, setDoneOpen] = useState(false);
  const doneList = useDoneTasks(doneOpen && state !== 'empty');

  const empty = state === 'empty' || (data != null && data.groups.length === 0);
  const groups = state === 'empty' ? [] : data?.groups ?? [];
  const doneCount = state === 'empty' ? 0 : data?.doneCount ?? 0;
  const doneRows = doneList.data ?? data?.done ?? [];

  const sections = useMemo<TodoSection[]>(() => [
    ...groups.map((g, i): TodoSection => ({ key: g.key, data: g.rows, first: i === 0 })),
    ...(doneCount > 0 ? [{ key: 'done' as const, data: doneOpen ? doneRows : [], first: groups.length === 0 && !empty }] : []),
  ], [groups, doneCount, doneOpen, doneRows, empty]);

  // A shared or private to-do opens its sharing sheet (the frame); "Edit" there goes on to the to-do's own sheet.
  const openTask = useCallback((v: TaskView) => {
    if (v.manual && (v.marker || v.priv)) openSheet('share-item', { type: 'task', localId: v.id, edit: { sheet: 'task', props: { task: v } } });
    else openSheet('task', { task: v });
  }, [openSheet]);
  const renderItem = useCallback<SectionListRenderItem<TaskView, TodoSection>>(({ item, index, section }) => (
    <TaskRow v={item} index={index} count={section.data.length} onOpen={section.key === 'done' ? undefined : openTask} />
  ), [openTask]);
  // prototype: the first section-header sits 8px under the area header, 20px under the add field (sharing on).
  const firstMargin = data?.sharing ? 20 : 8;
  const renderSectionHeader = useCallback(({ section }: { section: TodoSection }) => (section.key === 'done' ? (
    <SectionHeader
      title={tasksDone(doneCount, lang)}
      marginTop={section.first ? firstMargin : undefined}
      link={{ label: t(doneOpen ? 'hide' : 'show', lang), onPress: () => setDoneOpen((o) => !o) }}
    />
  ) : (
    <SectionHeader title={t(GROUP_TITLE[section.key], lang)} marginTop={section.first ? firstMargin : undefined} />
  )), [doneCount, doneOpen, lang, firstMargin]);

  return (
    <TabSectionList<TaskView, TodoSection>
      testID={state === 'empty' ? 'screen-agenda-empty' : demo && state === 'shared' ? 'screen-agenda-shared' : 'screen-agenda'}
      title={t('agenda', lang)}
      header={(
        <>
          {data?.sharing ? <AddField label={t('add-a-to-do', lang)} onPress={() => openSheet('task-add')} /> : null}
          {empty && (
            <EmptyState
              icon="todo"
              text={t('nothing-on-the-agenda', lang)}
              screen
              action={triage.enabled ? undefined : { label: t('turn-on-the-mail-check-in-settings-assistant', lang), onPress: () => router.push('/settings/assistant') }}
            />
          )}
        </>
      )}
      sections={sections}
      keyExtractor={keyOf}
      renderItem={renderItem}
      renderSectionHeader={renderSectionHeader}
      initialNumToRender={FIRST_RENDER}
      maxToRenderPerBatch={FIRST_RENDER}
      windowSize={11}
      ListFooterComponent={data?.sharing ? <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12, marginHorizontal: 4 }}>{t('only-to-dos-you-typed-are-shared-to-dos-from-you', lang)}</Txt> : null}
      onEndReached={doneOpen ? doneList.fetchNextPage : undefined}
    />
  );
}

const keyOf = (v: TaskView) => String(v.id);
