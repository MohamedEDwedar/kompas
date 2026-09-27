import { useState } from 'react';
import { Txt } from '../primitives/Txt';
import { Field } from '../Field';
import { Switch } from '../Switch';
import { Button } from '../Button';
import { useSheetSticky } from '../Sheet';
import { useQueryClient } from '@tanstack/react-query';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { getDb } from '@/data/db';
import { exportBackup, restoreBackup, setPassphrase } from '@/services/backup/BackupService';
import { BackupError } from '@/services/backup/crypto';
import { log } from '@/lib/log';
import { t } from '@/i18n';
import { backupMade } from '@/i18n/compose';

// prototype/parts/5b-extra-sheets.html sh-passphrase, Sheet/Passphrase (kompas-ui-spec.md §5.29, §12 #16).
// `set`: choose the passphrase (twice) and whether this phone remembers it. `backup`: the same, when a backup
// runs without a remembered passphrase, then backs up with it. `restore`: the one passphrase of the picked
// file; a wrong one or a file that is not a backup stays in the sheet as the inline `over` line.
export type PassphraseMode = 'set' | 'backup' | 'restore';
const MIN = 8;

export function Passphrase({ mode = 'set', includeImages = false, fileUri }: { mode?: PassphraseMode; includeImages?: boolean; fileUri?: string }) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const { closeSheet, showToast } = useOverlay();
  const queryClient = useQueryClient();
  const entering = mode === 'restore';
  // The demo shows the prototype's filled-in state (two masked fields).
  const [first, setFirst] = useState(demo ? 'correct horse' : '');
  const [second, setSecond] = useState(demo ? 'correct horse' : '');
  const [remember, setRemember] = useState(true);
  const [errors, setErrors] = useState<{ first?: string; second?: string }>({});
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (busy) return;
    if (demo) { closeSheet(); return showToast(t('opgeslagen', lang)); }
    const db = getDb();
    if (entering) {
      setBusy(true);
      try {
        await restoreBackup(db, fileUri!, first);
      } catch (e) {
        log.error('backup.restore failed', e);
        const code = e instanceof BackupError ? e.code : null;
        setErrors({ first: t(code === 'wrong-passphrase' ? 'verkeerde-wachtwoordzin' : code === 'corrupt' ? 'dit-bestand-is-geen-kompas-back-up' : 'kon-het-bestand-niet-lezen', lang) });
      } finally {
        setBusy(false);
      }
      return;
    }
    const next = { first: first.length < MIN ? t('minimaal-8-tekens', lang) : undefined, second: first.length >= MIN && first !== second ? t('de-wachtwoordzinnen-verschillen', lang) : undefined };
    setErrors(next);
    if (next.first || next.second) return;
    setBusy(true);
    try {
      await setPassphrase(db, first, remember);
      await queryClient.invalidateQueries({ queryKey: ['settings-snapshot'] });
      if (mode === 'backup') {
        const r = await exportBackup(db, { includeImages, passphrase: first });
        await queryClient.invalidateQueries({ queryKey: ['settings-snapshot'] });
        await queryClient.invalidateQueries({ queryKey: ['backups'] });
        closeSheet();
        showToast(backupMade(r.bytes, lang));
      } else {
        closeSheet();
        showToast(t('opgeslagen', lang));
      }
    } catch (e) {
      log.error('backup.passphrase failed', e);
      closeSheet();
      showToast(t(mode === 'backup' ? 'back-up-mislukt-probeer-het-opnieuw' : 'opslaan-mislukt-probeer-het-opnieuw', lang));
    } finally {
      setBusy(false);
    }
  }

  useSheetSticky(<Button label={t(mode === 'restore' ? 'herstellen' : mode === 'backup' ? 'nu-back-uppen' : 'opslaan', lang)} variant="primary" onPress={() => { void submit(); }} />);

  return (
    <>
      <Txt style="title">{t('wachtwoordzin', lang)}</Txt>
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>
        {t(entering ? 'voer-de-wachtwoordzin-van-deze-back-up-in' : 'zonder-wachtwoordzin-is-een-back-up-niet-te-open', lang)}
      </Txt>
      <Field testID="passphrase-1" label={t('wachtwoordzin', lang)} value={first} onChange={(v) => { setFirst(v); setErrors({}); }} error={errors.first} secure ltr />
      {!entering && (
        <>
          <Field testID="passphrase-2" label={t('herhaal-wachtwoordzin', lang)} value={second} onChange={(v) => { setSecond(v); setErrors((e) => ({ ...e, second: undefined })); }} error={errors.second} secure ltr />
          <Switch value={remember} onChange={setRemember} label={t('onthouden-op-deze-telefoon', lang)} />
        </>
      )}
    </>
  );
}
