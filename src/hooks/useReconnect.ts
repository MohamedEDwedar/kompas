import { useRef } from 'react';
import { t } from '@/i18n';
import { opensInBrowser } from '@/i18n/compose';
import { log } from '@/lib/log';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import type { SourceStatus } from '@/services/status/sourceStatus';
import { useBankActions } from './useBankConnect';

/** "Reconnect" (Today, Settings > Sources): one tap starts a new consent at the bank; a second tap while it starts does nothing. */
export function useReconnect(): (renew: NonNullable<SourceStatus['renew']>) => void {
  const { renew } = useBankActions();
  const showToast = useOverlay((s) => s.showToast);
  const busy = useRef(false);
  return ({ connectionId, name, country }) => {
    const { demo, lang } = useSession.getState();
    // The demo has no bank: it toasts its action, like the other demo banners.
    if (demo) return showToast(t('reconnect', lang));
    if (busy.current) return;
    busy.current = true;
    showToast(opensInBrowser(name, lang));
    renew(connectionId, { name, country })
      .catch((e) => { log.error('bank reconnect failed', String(e)); showToast(t('couldn-t-save-try-again', lang)); })
      .finally(() => { busy.current = false; });
  };
}
