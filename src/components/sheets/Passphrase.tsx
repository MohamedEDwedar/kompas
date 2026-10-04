import { useState } from 'react';
import { Txt } from '../primitives/Txt';
import { TextField } from '../primitives/Field';
import { Switch } from '../Switch';
import { Button } from '../Button';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { usePassphraseActions } from '@/hooks/useBackup';
import { BackupError } from '@/integrations/backup/crypto';
import { log } from '@/lib/log';
import { t } from '@/i18n';
import { backupMade } from '@/i18n/compose';

// prototype/parts/5b-extra-sheets.html sh-passphrase, Sheet/Passphrase (kompas-ui-spec.md §5.29, §12 #16).
// `set`: choose the passphrase (twice) and whether this phone remembers it. `backup`: the same, when a backup
// runs without a remembered passphrase, then backs up with it. `restore`: the one passphrase of the picked
// file; a wrong one or a file that is not a backup stays in the sheet as the inline `over` line.
export type PassphraseMode = 'set' | 'backup' | 'restore';
const MIN = 12;
const STRONG = 16; // below this a hint suggests a longer phrase

export function Passphrase({ mode = 'set', includeImages = false, fileUri }: { mode?: PassphraseMode; includeImages?: boolean; fileUri?: string }) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const closeSheet = useOverlay((s) => s.closeSheet);
  const showToast = useOverlay((s) => s.showToast);
  const actions = usePassphraseActions();
  const entering = mode === 'restore';
  // The demo shows the prototype's filled-in state (two masked fields).
  const [first, setFirst] = useState(demo ? 'correct horse' : '');
  const [second, setSecond] = useState(demo ? 'correct horse' : '');
  const [remember, setRemember] = useState(true);
  const [errors, setErrors] = useState<{ first?: string; second?: string }>({});
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (busy) return;
    if (demo) { closeSheet(); return showToast(t('saved', lang)); }
    if (entering) {
      setBusy(true);
      try {
        await actions.restore(fileUri!, first);
      } catch (e) {
        log.error('backup.restore failed', e);
        const code = e instanceof BackupError ? e.code : null;
        setErrors({ first: t(code === 'wrong-passphrase' ? 'wrong-passphrase' : code === 'corrupt' ? 'this-file-is-not-a-kompas-backup' : 'couldn-t-read-the-file', lang) });
      } finally {
        setBusy(false);
      }
      return;
    }
    const next = { first: first.length < MIN ? t('at-least-12-characters', lang) : undefined, second: first.length >= MIN && first !== second ? t('the-passphrases-differ', lang) : undefined };
    setErrors(next);
    if (next.first || next.second) return;
    setBusy(true);
    try {
      const made = await actions.save(first, remember, mode === 'backup' ? { includeImages } : undefined);
      if (made) {
        closeSheet();
        showToast(backupMade(made.bytes, lang));
      } else {
        closeSheet();
        showToast(t('saved', lang));
      }
    } catch (e) {
      log.error('backup.passphrase failed', e);
      closeSheet();
      showToast(t(mode === 'backup' ? 'backup-failed-try-again' : 'couldn-t-save-try-again', lang));
    } finally {
      setBusy(false);
    }
  }

  useSheetSticky(<Button label={t(mode === 'restore' ? 'restore' : mode === 'backup' ? 'back-up-now' : 'save', lang)} variant="primary" onPress={() => { void submit(); }} />);

  return (
    <>
      <Txt style="title">{t('passphrase', lang)}</Txt>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>
        {t(entering ? 'enter-the-passphrase-of-this-backup' : 'without-the-passphrase-a-backup-cannot-be-opened', lang)}
      </Txt>
      <TextField testID="passphrase-1-input" label={t('passphrase', lang)} value={first} onChangeText={(v) => { setFirst(v); setErrors({}); }} error={errors.first} secure ltr />
      {!demo && !entering && !errors.first && first.length > 0 && first.length < STRONG && (
        <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 6 }}>{t('longer-is-stronger-try-a-phrase-of-several-words', lang)}</Txt>
      )}
      {!entering && (
        <>
          <TextField testID="passphrase-2-input" label={t('repeat-passphrase', lang)} value={second} onChangeText={(v) => { setSecond(v); setErrors((e) => ({ ...e, second: undefined })); }} error={errors.second} secure ltr />
          <Switch value={remember} onChange={setRemember} label={t('remember-on-this-phone', lang)} />
        </>
      )}
    </>
  );
}
