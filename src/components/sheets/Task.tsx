import { useState } from 'react';
import { Linking, View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { Button } from '../Button';
import { Chip } from '../Chip';
import { KvRow } from '../KvRow';
import { List } from '../List';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession, type Lang } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { t } from '@/i18n';
import { demoClock } from '@/lib/clock';
import { DEMO_TASKS } from '@/data/demo/tasks';
import { taskView, useTaskAction, type TaskChip, type TaskView } from '@/hooks/useTasks';
import { amsterdamDay } from '@/lib/dates';
import { log } from '@/lib/log';

// prototype/parts/5b-extra-sheets.html Sheet/Task (spec 2026-09-27 §5): one "Te doen" item — title, the one-line
// summary, chips, the fields the mail gave — and Gedaan / Niet relevant (both close it and drop its pending
// reminder) and Open e-mail (hidden without a mail link). A "Klopt dit?" item asks Ja / Nee first: Nee dismisses it,
// Ja clears the flag and the normal buttons show. The demo (no props, `?sheet=sh-task`) shows the demo appointment
// and writes nothing.
const CHIP_LABEL: Record<TaskChip, string> = { urgent: 'urgent', check: 'is-this-right', changed: 'changed', cancelled: 'cancelled' };
const demoTask = (lang: Lang) => taskView(DEMO_TASKS.open[1], amsterdamDay(demoClock()), lang);

export function Task({ task: given }: { task?: TaskView }) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const closeSheet = useOverlay((s) => s.closeSheet);
  const showToast = useOverlay((s) => s.showToast);
  const action = useTaskAction();
  const task = given ?? demoTask(lang);
  const [asking, setAsking] = useState(task.needsCheck);
  const writes = !demo && given != null;

  async function run(a: { close: 'done' | 'dismissed' } | { answer: boolean }) {
    const closes = 'close' in a || !a.answer;
    if (closes) closeSheet();
    else setAsking(false);
    if (!writes) return;
    try {
      await action.mutateAsync({ id: task.id, ...a });
    } catch (e) {
      log.error('tasks.action failed', String(e));
      showToast(t('couldn-t-save-try-again', lang));
    }
  }
  function openMail() {
    if (!task.openUrl || !writes) return closeSheet();
    Linking.openURL(task.openUrl).catch((e) => log.warn('tasks.openMail failed', String(e)));
  }

  useSheetSticky(
    <>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        {asking ? (
          <>
            <View style={{ flex: 1 }}><Button label={t('yes', lang)} variant="primary" onPress={() => { void run({ answer: true }); }} /></View>
            <View style={{ flex: 1 }}><Button label={t('no', lang)} variant="secondary" onPress={() => { void run({ answer: false }); }} /></View>
          </>
        ) : (
          <>
            <View style={{ flex: 1 }}><Button label={t('done-2', lang)} variant="primary" onPress={() => { void run({ close: 'done' }); }} /></View>
            <View style={{ flex: 1 }}><Button label={t('not-relevant', lang)} variant="secondary" onPress={() => { void run({ close: 'dismissed' }); }} /></View>
          </>
        )}
      </View>
      {task.openUrl && <Button label={t('open-e-mail', lang)} variant="text" style={{ width: '100%', marginTop: 8 }} onPress={openMail} />}
    </>,
  );

  const chips = task.chips.filter((c) => c !== 'check' || asking);
  const kv = (k: string, v: string | null) => (v ? <KvRow key={k} k={t(k, lang)} v={<Txt>{v}</Txt>} minHeight={40} /> : null);
  return (
    <>
      <Txt style="title">{task.title}</Txt>
      {task.summary && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{task.summary}</Txt>}
      {chips.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
          {chips.map((c) => <Chip key={c} sm label={t(CHIP_LABEL[c], lang)} />)}
        </View>
      )}
      {/* `.list`: a rule hairline between the rows (5b-extra-sheets.html Sheet/Task). */}
      <View style={{ marginTop: 12 }}><List>
        {kv('kind', t(task.kind === 'appointment' ? 'appointment' : 'action', lang))}
        {kv('when', task.when)}
        {kv('due', task.due)}
        {kv('location', task.place)}
        {kv('from', task.from)}
      </List></View>
      {asking && <Txt style="section" textStyle={{ marginTop: 16 }}>{t('is-this-right', lang)}</Txt>}
    </>
  );
}
