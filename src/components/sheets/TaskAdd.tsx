import { useState } from 'react';
import { Txt } from '../primitives/Txt';
import { TextField } from '../primitives/Field';
import { Button } from '../Button';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useAddTask } from '@/hooks/useTasks';
import { log, safeErr } from '@/lib/log';
import { t } from '@/i18n';

// prototype/parts/5b-extra-sheets.html Sheet/TaskAdd: the title of a to-do the owner types. It is shared with the household when
// to-dos are (only typed to-dos are, never one from mail). Over Today in the demo it writes nothing.
export function TaskAdd() {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const demo = useSession((s) => s.demo);
  const { closeSheet, showToast } = useOverlay();
  const add = useAddTask();
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);

  function save() {
    const clean = title.trim();
    if (!clean) return setError(t('enter-a-name', lang));
    if (demo) return closeSheet();
    add.mutateAsync(clean).then(closeSheet, (e) => { log.error('task add failed', safeErr(e)); showToast(t('couldn-t-save-try-again', lang)); });
  }
  useSheetSticky(<Button label={t('add', lang)} variant="primary" onPress={save} />);

  return (
    <>
      <Txt style="title">{t('new-to-do', lang)}</Txt>
      <TextField label={t('what-needs-doing', lang)} value={title} onChangeText={(v) => { setTitle(v); setError(null); }} autoFocus />
      {error ? <Txt style="meta" color={color.over} textStyle={{ marginTop: 6 }}>{error}</Txt> : null}
    </>
  );
}
