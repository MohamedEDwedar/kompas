import { useState } from 'react';
import { Txt } from '../primitives/Txt';
import { TextField } from '../primitives/Field';
import { Button } from '../Button';
import { useSheetSticky } from '../Sheet';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { t } from '@/i18n';
import { useSaveReceiptStore } from '@/hooks/useReceiptWrites';
import { log } from '@/lib/log';

// prototype/parts/5b-extra-sheets.html Sheet/ReceiptStore (§5.35, §12 item 17): the receipt review's store
// title → its name and town. The bare sheet is the prototype's own Lidl, Veghel.
export function ReceiptStore({ receiptId, merchant = 'Lidl', store = 'Veghel' }: { receiptId?: number; merchant?: string; store?: string | null } = {}) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const closeSheet = useOverlay((s) => s.closeSheet);
  const toast = useOverlay((s) => s.showToast);
  const save = useSaveReceiptStore();
  const [name, setName] = useState(merchant);
  const [place, setPlace] = useState(store ?? '');

  async function onSave() {
    closeSheet();
    if (demo || receiptId == null) return;
    try {
      await save.mutateAsync({ receiptId, merchant: name, store: place.trim() || null });
    } catch (e) {
      log.error('receipt.store save failed', String(e));
      toast(t('couldn-t-save-try-again', lang));
    }
  }

  useSheetSticky(<Button label={t('save', lang)} variant="primary" onPress={() => { void onSave(); }} />);

  return (
    <>
      <Txt style="title">{t('shop', lang)}</Txt>
      <TextField label={t('name', lang)} value={name} onChangeText={setName} />
      <TextField label={t('town', lang)} value={place} onChangeText={setPlace} />
    </>
  );
}
