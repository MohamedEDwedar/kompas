import { useEffect } from 'react';
import { incomingShare } from '@/platform/registry';
import { parseSharedText } from '@/services/share';
import { useOverlay } from '@/state/overlay';
import { log } from '@/lib/log';
import { prefillAmount } from '@/lib/money';
import { useSession } from '@/state/session';

// Phase 6b Task 3 (§15.1): "Delen → Kompas" from a shop app or the browser opens "Kan ik dit betalen?" with the
// shared price and title. Rendered inside DbGate (the check reads Today's figures).
export function ShareTarget() {
  const { text, clear } = incomingShare().useText();
  const openSheet = useOverlay((s) => s.openSheet);
  useEffect(() => {
    if (!text) return;
    const { amountCents, label } = parseSharedText(text);
    log.info('share target', { amount: amountCents != null, label: label != null });
    openSheet('check', {
      ...(amountCents != null && { amountText: prefillAmount(amountCents, { lang: useSession.getState().lang }) }), // the owner's notation
      ...(label && { label }),
    });
    clear();
  }, [text, clear, openSheet]);
  return null;
}
