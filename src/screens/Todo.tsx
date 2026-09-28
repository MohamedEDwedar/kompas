import { memo, useCallback, useMemo, useState } from 'react';
import { useRouter } from 'expo-router';
import { SectionList, View, type SectionListRenderItem } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SectionHeader } from '@/components/SectionHeader';
import { ListSlice } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { EmptyState } from '@/components/EmptyState';
import { Txt } from '@/components/primitives/Txt';
import { useTheme } from '@/lib/theme';
import { useSession, type Lang } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useDoneTasks, useTasks, type TaskChip, type TaskGroupKey, type TaskView } from '@/hooks/useTasks';
import { useTriageSettings } from '@/hooks/useTriageSettings';
import { t } from '@/i18n';
import { tasksDone } from '@/i18n/compose';

// prototype/parts/4b-extra-screens.html Screen/Todo and Screen/Todo-Empty (spec 2026-09-27 §5). The open items in
// groups (useTasks: Amsterdam days, undated by urgency), then "Gedaan (n)" collapsed until its link is tapped. A row
// opens Sheet/Task. Empty: one line, and while the mail check is off the button to Settings → AI.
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
  const tile = { icon: v.kind === 'appointment' ? ('calendar' as const) : ('flag' as const), color: color.brand };
  return (
    <ListSlice index={index} count={count}>
      {onOpen
        ? <ListRow two chevron tile={tile} title={v.title} sub={v.meta} chips={chipsOf(v, lang)} onPress={() => onOpen(v)} />
        : <ListRow two tile={tile} title={v.title} sub={v.meta} />}
    </ListSlice>
  );
});

export function Todo() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const state = useSession((s) => s.state);
  const { color, space } = useTheme();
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

  const openTask = useCallback((v: TaskView) => openSheet('task', { task: v }), [openSheet]);
  const renderItem = useCallback<SectionListRenderItem<TaskView, TodoSection>>(({ item, index, section }) => (
    <TaskRow v={item} index={index} count={section.data.length} onOpen={section.key === 'done' ? undefined : openTask} />
  ), [openTask]);
  // prototype: the first section-header has its own inline margin-top:20px, like the Inbox.
  const renderSectionHeader = useCallback(({ section }: { section: TodoSection }) => (section.key === 'done' ? (
    <SectionHeader
      title={tasksDone(doneCount, lang)}
      marginTop={section.first ? 20 : undefined}
      link={{ label: t(doneOpen ? 'hide' : 'show', lang), onPress: () => setDoneOpen((o) => !o) }}
    />
  ) : (
    <SectionHeader title={t(GROUP_TITLE[section.key], lang)} marginTop={section.first ? 20 : undefined} />
  )), [doneCount, doneOpen, lang]);

  return (
    <View testID={state === 'empty' ? 'screen-todo-empty' : 'screen-todo'} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('today', lang), onPress: () => router.push('/') }} />
      <SectionList<TaskView, TodoSection>
        testID="todo-list"
        contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: space['6'] }}
        stickySectionHeadersEnabled={false}
        ListHeaderComponent={(
          <>
            <Txt style="title" textStyle={{ marginTop: 4 }}>{t('to-do', lang)}</Txt>
            {empty && (
              <EmptyState
                icon="todo"
                text={t('nothing-to-do-yet', lang)}
                screen
                action={triage.enabled ? undefined : { label: t('turn-on-mail-check', lang), onPress: () => router.push('/settings/ai') }}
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
        onEndReached={doneOpen ? doneList.fetchNextPage : undefined}
        onEndReachedThreshold={1}
      />
    </View>
  );
}

const keyOf = (v: TaskView) => String(v.id);
