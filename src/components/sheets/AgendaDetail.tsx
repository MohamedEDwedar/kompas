import { useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { Button } from '../Button';
import { Chip } from '../Chip';
import { KvRow } from '../KvRow';
import { List } from '../List';
import { useSheetSticky } from '../Sheet';
import { useAgendaDelete } from './AgendaItem';
import { useTheme } from '@/lib/theme';
import { useSession, type Lang } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useAgendaItem, useAgendaMailUrl, useAgendaWrites } from '@/hooks/useAgenda';
import { useTaskAction } from '@/hooks/useTasks';
import { DEMO_AGENDA_DAY } from '@/data/demo/agenda';
import { alertAtFor, effectiveAlertMode, type AgendaTask, type AlertMode } from '@/engine/agenda';
import { displayNameFor } from '@/integrations/mail/senders';
import { agendaAlert, agendaDayTime } from '@/i18n/compose';
import { useClock } from '@/lib/clock';
import { addDays, amsterdamDay, formatDay } from '@/lib/dates';
import { log, safeErr } from '@/lib/log';
import { t, trStored } from '@/i18n';

// prototype/parts/areas/agenda-sheets.html #sh-agenda-detail (Clarity C4): one item's date, place, alert and sender with Done, Edit,
// Open e-mail, Not relevant and Delete. A mail item Kompas is unsure of asks "Is this right?" first (Yes clears it, No dismisses it).
// Bare (`?sheet=sh-agenda-detail`) it shows the demo Tandarts and writes nothing.
const ALERT_LABEL: Record<AlertMode, string> = { none: 'no-alert', at: 'at-time', '15m': '15-min-before', '1h': '1-hour-before', '1d': '1-day-before' };

// The alert line: what the item really gets (alertAtFor), named by its mode: a mail item with none of its own has the day-before reminder.
function alertText(k: AgendaTask, lang: Lang): string | null {
  const at = alertAtFor(k);
  if (!at) return null;
  const mode = effectiveAlertMode(k) ?? '1d';
  const timed = !!(k.startsAt || k.dueTime);
  if (mode === 'at' && !timed) return t('on-the-day-9-00', lang);
  return agendaAlert(t(ALERT_LABEL[mode], lang), at.slice(11, 16), lang);
}

export function AgendaDetail({ id: given }: { id?: number }) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const now = useClock();
  const { closeSheet, openSheet, showToast } = useOverlay();
  const id = given ?? (demo ? 2 : undefined);
  const task = useAgendaItem(id);
  const writes = useAgendaWrites();
  const action = useTaskAction();
  const mailUrl = useAgendaMailUrl(id, task?.source === 'mail');
  const confirmDelete = useAgendaDelete(id, task?.source === 'mail', lang);
  const [answered, setAnswered] = useState(false);
  const asking = !!task?.needsCheck && !answered;
  const real = !demo && id != null;

  // An old notification can open an item that was deleted since.
  const gone = task === null;
  useEffect(() => {
    if (!gone) return;
    closeSheet();
    showToast(t('item-deleted', lang));
  }, [gone]); // eslint-disable-line react-hooks/exhaustive-deps

  const fail = (e: unknown, what: string) => {
    log.error(`agenda ${what} failed`, safeErr(e));
    showToast(t('couldn-t-save-try-again', lang));
  };
  async function triage(a: { id: number; answer: boolean } | { id: number; close: 'dismissed' }) {
    const closes = 'close' in a || !a.answer;
    if (closes) closeSheet(); else setAnswered(true);
    if (!real) return;
    try { await action.mutateAsync(a); } catch (e) { fail(e, 'triage'); }
  }
  async function toggleDone() {
    closeSheet();
    if (!real || !task) return;
    try { await writes.setDone(task.id, task.status !== 'done'); } catch (e) { fail(e, 'done'); }
  }
  function openMail() {
    if (!mailUrl || !real) return closeSheet();
    Linking.openURL(mailUrl).catch((e) => log.warn('agenda openMail failed', safeErr(e)));
  }

  useSheetSticky(task ? (
    <>
      {asking ? (
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <View style={{ flex: 1 }}><Button label={t('yes', lang)} variant="primary" onPress={() => { void triage({ id: task.id, answer: true }); }} /></View>
          <View style={{ flex: 1 }}><Button label={t('no', lang)} variant="secondary" onPress={() => { void triage({ id: task.id, answer: false }); }} /></View>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <View style={{ flex: 1 }}><Button label={t(task.status === 'done' ? 'mark-as-not-done' : 'done-2', lang)} variant="primary" onPress={() => { void toggleDone(); }} /></View>
          <View style={{ flex: 1 }}><Button label={t('edit', lang)} variant="secondary" onPress={() => openSheet('agenda-item', { id: task.id })} /></View>
        </View>
      )}
      {task.source === 'mail' && (demo || mailUrl) && <Button label={t('open-e-mail', lang)} variant="text" style={{ width: '100%', marginTop: 8 }} onPress={openMail} />}
      {task.source === 'mail' && <Button label={t('not-relevant', lang)} variant="text" style={{ width: '100%' }} onPress={() => { void triage({ id: task.id, close: 'dismissed' }); }} />}
      <Button label={t('delete', lang)} variant="danger" style={{ width: '100%' }} onPress={confirmDelete} />
    </>
  ) : null);

  if (!task) return null;
  const today = demo ? DEMO_AGENDA_DAY : amsterdamDay(now);
  const day = task.startsAt?.slice(0, 10) ?? task.dueAt;
  const time = task.startsAt?.slice(11, 16) ?? task.dueTime;
  const end = task.startsAt ? task.endsAt?.slice(11, 16) : null;
  const dayText = day ? (day === today ? t('today', lang) : day === addDays(today, 1) ? t('tomorrow-2', lang) : formatDay(day, lang)) : null;
  const chips = [task.urgency >= 3 && 'urgent', asking && 'check', task.change].filter((c): c is 'urgent' | 'check' | 'changed' | 'cancelled' => !!c);
  const CHIP = { urgent: 'urgent', check: 'is-this-right', changed: 'changed', cancelled: 'cancelled' } as const;
  const kv = (k: string, v: string | null) => (v ? <KvRow key={k} k={t(k, lang)} v={<Txt>{v}</Txt>} minHeight={40} /> : null);
  return (
    <>
      <Txt style="title">{trStored(task.title, lang)}</Txt>
      {chips.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
          {chips.map((c) => <Chip key={c} sm label={t(CHIP[c], lang)} />)}
        </View>
      )}
      {(task.notes ?? task.summary) && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{task.notes ?? task.summary}</Txt>}
      <View style={{ marginTop: 12 }}><List>
        {kv('date', dayText && agendaDayTime(dayText, time, lang, end))}
        {kv('place', task.place && trStored(task.place, lang))}
        {kv('alert', alertText(task, lang))}
        {kv('from', task.source === 'mail' ? displayNameFor(task.sender) : null)}
      </List></View>
      {asking && <Txt style="section" textStyle={{ marginTop: 16 }}>{t('is-this-right', lang)}</Txt>}
    </>
  );
}
