import { useState } from 'react';
import { useRouter } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SectionHeader } from '@/components/SectionHeader';
import { List } from '@/components/List';
import { ListRow } from '@/components/ListRow';
import { EmptyState } from '@/components/EmptyState';
import { Txt } from '@/components/primitives/Txt';
import { useTheme } from '@/lib/theme';
import { useSession, type Lang } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useTasks, type TaskChip, type TaskGroupKey, type TaskView } from '@/hooks/useTasks';
import { useTriageSettings } from '@/hooks/useTriageSettings';
import { t } from '@/i18n';
import { tasksDone } from '@/i18n/compose';

// prototype/parts/4b-extra-screens.html Screen/Todo and Screen/Todo-Empty (spec 2026-09-27 §5). The open items in
// groups (useTasks: Amsterdam days, undated by urgency), then "Gedaan (n)" collapsed until its link is tapped. A row
// opens Sheet/Task. Empty: one line, and while the mail check is off the button to Settings → AI.
const GROUP_TITLE: Record<TaskGroupKey, string> = { today: 'vandaag-urgent', week: 'deze-week', later: 'later', nodate: 'zonder-datum' };
const CHIP_LABEL: Record<TaskChip, string> = { urgent: 'urgent', check: 'klopt-dit', changed: 'gewijzigd', cancelled: 'geannuleerd' };
// Plain chips (`.chip.sm`): the status colours mean budget status only (AGENTS.md §3), so Urgent is not `tight`.
const chipsOf = (v: TaskView, lang: Lang) => v.chips.map((c) => ({ label: t(CHIP_LABEL[c], lang) }));

export function Todo() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const state = useSession((s) => s.state);
  const { color, space } = useTheme();
  const openSheet = useOverlay((s) => s.openSheet);
  const data = useTasks();
  const triage = useTriageSettings();
  const [doneOpen, setDoneOpen] = useState(false);

  const empty = state === 'empty' || (data != null && data.groups.length === 0);
  const groups = state === 'empty' ? [] : data?.groups ?? [];
  const done = state === 'empty' ? [] : data?.done ?? [];
  const tile = (v: TaskView) => ({ icon: v.kind === 'appointment' ? ('calendar' as const) : ('flag' as const), color: color.brand });

  return (
    <View testID={state === 'empty' ? 'screen-todo-empty' : 'screen-todo'} style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('vandaag', lang), onPress: () => router.push('/') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('te-doen', lang)}</Txt>
        {empty && (
          <EmptyState
            icon="todo"
            text={t('nog-niets-te-doen', lang)}
            paddingTop={96}
            action={triage.enabled ? undefined : { label: t('e-mailcontrole-aanzetten', lang), onPress: () => router.push('/settings/ai') }}
          />
        )}
        {groups.map((g, i) => (
          <View key={g.key}>
            {/* prototype: the first section-header has its own inline margin-top:20px, like the Inbox. */}
            <SectionHeader title={t(GROUP_TITLE[g.key], lang)} marginTop={i === 0 ? 20 : undefined} />
            <List card>
              {g.rows.map((v) => (
                <ListRow key={v.id} two chevron tile={tile(v)} title={v.title} sub={v.meta} chips={chipsOf(v, lang)} onPress={() => openSheet('task', { task: v })} />
              ))}
            </List>
          </View>
        ))}
        {done.length > 0 && (
          <>
            <SectionHeader
              title={tasksDone(done.length, lang)}
              marginTop={groups.length === 0 && !empty ? 20 : undefined}
              link={{ label: t(doneOpen ? 'verbergen' : 'tonen', lang), onPress: () => setDoneOpen((o) => !o) }}
            />
            {doneOpen && (
              <List card>
                {done.map((v) => <ListRow key={v.id} two tile={tile(v)} title={v.title} sub={v.meta} />)}
              </List>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}
