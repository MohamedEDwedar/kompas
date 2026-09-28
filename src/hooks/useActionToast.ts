import { useCallback } from 'react';
import { useOverlay, type ToastAction } from '@/state/overlay';
import { useSession } from '@/state/session';
import { t } from '@/i18n';

// Most D-stage actions (confirm a candidate, save a goal, park a wish, link a receipt, connect a mailbox,
// import a file, …) are not backed by storage until their phase builds them. In demo they toast the
// prototype's result; outside demo they must never claim one, so the toast says "Nog niet beschikbaar"
// (closeout C). Replace a call site with a plain showToast once its phase stores the result.
export function useActionToast(): (text: string, action?: ToastAction) => void {
  const demo = useSession((s) => s.demo);
  const lang = useSession((s) => s.lang);
  const showToast = useOverlay((s) => s.showToast);
  return useCallback((text, action) => (demo ? showToast(text, action) : showToast(t('not-available-yet', lang))), [demo, lang, showToast]);
}
