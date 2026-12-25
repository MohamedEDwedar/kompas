import { useState } from 'react';
import { ScrollView } from 'react-native';
import { Txt } from '../primitives/Txt';
import { TextField } from '../primitives/Field';
import { Button } from '../Button';
import { Chip } from '../Chip';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession, type Lang } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useAgendaItem, useAgendaWrites } from '@/hooks/useAgenda';
import type { AgendaTask, AlertMode } from '@/engine/agenda';
import type { ManualTaskInput } from '@/data/repos/tasks';
import { endDateText, latinDigits, parseEndDate } from '@/lib/parseDay';
import { log, safeErr } from '@/lib/log';
import { t } from '@/i18n';

// prototype/parts/areas/agenda-sheets.html #sh-agenda-item (new; the title follows the kind the + sheet gave) and #sh-agenda-item-edit
// (every field filled, all five alerts, "Your changes win over later emails." for a mail item). Typed and mail items edit the same way.
// The date is typed (parseEndDate reads any digits and "1-3-2027" / "1 mrt 2027" / "2027-03-01"); there is no native picker in the app.
export interface AgendaForm { kind: 'appointment' | 'reminder'; title: string; date: string; time: string; place: string; alert: AlertMode | null; notes: string }

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
/** "9:30", "٠٩:٣٠" or "09:30" → '09:30'; anything else → null. */
const readTime = (s: string): string | null => { const x = latinDigits(s).trim().padStart(5, '0'); return TIME.test(x) ? x : null; };

/** The form as the row to store. `keepEnd`: an appointment's end (a mail item's), kept only while it is still later than the new start, on that day. A reminder may have no day: then it has no time and no alert. */
export function toTaskFields(f: AgendaForm, keepEnd: string | null = null): ManualTaskInput {
  const time = readTime(f.time);
  const date = parseEndDate(f.date);
  const base = { title: f.title.trim(), place: f.place.trim() || null, notes: f.notes.trim() || null, alertMode: !time && (f.alert === '15m' || f.alert === '1h') ? 'at' : f.alert }; // 15 min and 1 hour need a time
  if (f.kind === 'appointment') {
    return { kind: 'appointment', ...base, startsAt: date && time ? `${date}T${time}` : null, endsAt: date && time && keepEnd?.startsWith(date) && keepEnd.slice(11, 16) > time ? keepEnd : null, dueAt: time ? null : date, dueTime: null };
  }
  if (!date) return { kind: 'action', ...base, alertMode: 'none', startsAt: null, endsAt: null, dueAt: null, dueTime: null };
  return { kind: 'action', ...base, startsAt: null, endsAt: null, dueAt: date, dueTime: time };
}

export function fromTask(task: AgendaTask): AgendaForm {
  return {
    kind: task.kind === 'appointment' ? 'appointment' : 'reminder', title: task.title, date: endDateText(task.startsAt?.slice(0, 10) ?? task.dueAt),
    time: task.startsAt?.slice(11, 16) ?? task.dueTime ?? '', place: task.place ?? '', alert: task.alertMode, notes: task.notes ?? '',
  };
}

// 15 min and 1 hour need a time. An all-day item offers no alert, on the day (9:00) and 1 day before.
const CHOICES: { mode: AlertMode; label: string; timed: boolean }[] = [
  { mode: 'none', label: 'no-alert', timed: false }, { mode: 'at', label: 'at-time', timed: false }, { mode: '15m', label: '15-min-before', timed: true },
  { mode: '1h', label: '1-hour-before', timed: true }, { mode: '1d', label: '1-day-before', timed: false },
];

/** Delete asks first, Cancel has the focus; a mail item says it stays gone. Confirming closes the dialog and the sheet, then toasts. */
export function useAgendaDelete(id: number | undefined, mail: boolean, lang: Lang) {
  const { openDialog, closeDialog, closeSheet, showToast } = useOverlay();
  const demo = useSession((s) => s.demo);
  const writes = useAgendaWrites();
  return () => openDialog('agenda-delete', {
    title: t('delete-this-item', lang), body: mail ? t('it-will-not-come-back-from-your-mail', lang) : '',
    actions: [
      { label: t('cancel', lang), variant: 'secondary', autofocus: true, onPress: closeDialog },
      { label: t('delete', lang), variant: 'danger', onPress: async () => {
        closeDialog();
        closeSheet();
        if (!demo && id != null) {
          try { await writes.remove(id); } catch (e) { log.error('agenda delete failed', safeErr(e)); return showToast(t('couldn-t-save-try-again', lang)); }
        }
        showToast(t('item-deleted', lang));
      } },
    ],
  });
}

/** An edit waits for the item to load: a form seeded blank would save nothing over the item's place, notes, time and alert. */
export function AgendaItem({ kind = 'appointment', id }: { kind?: 'appointment' | 'reminder'; id?: number }) {
  const existing = useAgendaItem(id);
  if (id != null && !existing) return null;
  return <ItemForm kind={kind} id={id} existing={existing ?? undefined} />;
}

function ItemForm({ kind, id, existing }: { kind: 'appointment' | 'reminder'; id?: number; existing?: AgendaTask }) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const { closeSheet, showToast } = useOverlay();
  const writes = useAgendaWrites();
  const isMail = existing?.source === 'mail';
  const confirmDelete = useAgendaDelete(id, isMail, lang);
  const [form, setForm] = useState<AgendaForm>(() => (existing ? fromTask(existing) : { kind, title: '', date: '', time: '', place: '', alert: null, notes: '' }));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof AgendaForm>(k: K, v: AgendaForm[K]) => { setForm((f) => ({ ...f, [k]: v })); setError(null); };
  // The time only sets the time: the alert is kept while it is typed ("1", "11", "11:" are no times yet) and mapped to "at" where it is shown and saved.
  const setTime = (v: string) => set('time', v);
  const editing = id != null;
  const timed = readTime(form.time) != null;

  function save() {
    if (!form.title.trim()) return setError(t('enter-a-name', lang));
    // Only an appointment needs a day; a reminder may be left undated (it then lands under "No date" without an alert).
    if (!parseEndDate(form.date) && (form.kind === 'appointment' || form.date.trim() || form.time.trim())) return setError(t('pick-a-date', lang));
    if (form.time.trim() && !timed) return setError(t('enter-a-time-like-10-30', lang));
    if (saving) return;
    const done = () => { closeSheet(); showToast(t('saved', lang)); };
    if (demo) return done();
    const fields = toTaskFields(form, existing?.endsAt ?? null);
    setSaving(true);
    writes.save(editing ? { id: id!, ...fields } : fields).then(done, (e) => { setSaving(false); log.error('agenda save failed', safeErr(e)); showToast(t('couldn-t-save-try-again', lang)); });
  }
  useSheetSticky(
    <>
      <Button label={t('save', lang)} variant="primary" onPress={save} disabled={saving} />
      {editing && <Button label={t('delete', lang)} variant="danger" style={{ width: '100%', marginTop: 8 }} onPress={confirmDelete} />}
    </>,
  );

  const title = `${editing ? 'edit' : 'new'}-${form.kind === 'appointment' ? 'appointment' : 'reminder'}`;
  // An item with no alert of its own shows the one it really gets: a typed one 1 h before (timed) or on the day; a mail one has its day-before reminder, so none is pressed.
  const alert = !timed && (form.alert === '15m' || form.alert === '1h') ? 'at' : form.alert;
  const pressed = alert ?? (isMail ? null : timed ? '1h' : 'at');
  const label = (c: (typeof CHOICES)[number]) => (c.mode === 'at' && !timed ? 'on-the-day-9-00' : c.label);
  return (
    <>
      <Txt style="title">{t(title, lang)}</Txt>
      <TextField label={t('title', lang)} value={form.title} onChangeText={(v) => set('title', v)} autoFocus={!editing} />
      <TextField label={t('date', lang)} value={form.date} onChangeText={(v) => set('date', v)} placeholder={t('pick-a-date', lang)} ltr keyboardType="numbers-and-punctuation" />
      <TextField label={t('time-optional', lang)} value={form.time} onChangeText={setTime} ltr keyboardType="numbers-and-punctuation" />
      <TextField label={t('place-optional', lang)} value={form.place} onChangeText={(v) => set('place', v)} />
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 16, marginBottom: 6 }}>{t('alert', lang)}</Txt>
      {/* `.chips.scroll-x`: one row, scrolled sideways, never wrapped; 4px under it. */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 4 }}>
        {CHOICES.filter((c) => timed || !c.timed).map((c) => <Chip key={c.mode} variant="filter" label={t(label(c), lang)} pressed={pressed === c.mode} onPress={() => set('alert', c.mode)} />)}
      </ScrollView>
      <TextField label={t('notes', lang)} value={form.notes} onChangeText={(v) => set('notes', v)} />
      {isMail ? <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>{t('your-changes-win-over-later-emails', lang)}</Txt> : null}
      {error ? <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{error}</Txt> : null}
    </>
  );
}
