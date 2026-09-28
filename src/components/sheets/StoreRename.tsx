import { useState } from 'react';
import { Txt } from '../primitives/Txt';
import { TextField } from '../primitives/Field';
import { Button } from '../Button';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useRenameStore } from '@/hooks/useStoreWrites';
import { STORE_NAME_MAX } from '@/services/stores/manual';
import { log } from '@/lib/log';
import { t } from '@/i18n';

// prototype/parts/5b-extra-sheets.html Sheet/StoreRename (stores spec §3.3): the store's name, the owner's for good —
// the AI never replaces it. Save waits for a name (1–40 characters). Bare, the demo's Albert Heijn.
export function StoreRename({ storeKey = 'albert heijn', name: current = 'Albert Heijn' }: { storeKey?: string; name?: string } = {}) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const { closeSheet, showToast: toast } = useOverlay();
  const rename = useRenameStore();
  const [name, setName] = useState(current);
  const ready = name.trim().length > 0;

  async function onSave() {
    closeSheet();
    if (demo) return toast(t('name-saved', lang));
    try {
      await rename.mutateAsync({ storeKey, name });
      toast(t('name-saved', lang));
    } catch (e) {
      log.error('store.rename failed', String(e));
      toast(t('couldn-t-save-try-again', lang));
    }
  }

  useSheetSticky(<Button label={t('save', lang)} variant="primary" disabled={!ready} onPress={() => { void onSave(); }} />);

  return (
    <>
      <Txt style="title">{t('rename', lang)}</Txt>
      <TextField label={t('name', lang)} value={name} onChangeText={(v) => setName(v.slice(0, STORE_NAME_MAX))} />
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 12 }}>{t('kompas-keeps-this-name-the-ai-never-replaces-it', lang)}</Txt>
    </>
  );
}
