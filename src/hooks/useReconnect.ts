import { useRouter } from 'expo-router';
import { t } from '@/i18n';
import { opensInBrowser } from '@/i18n/compose';
import { log } from '@/lib/log';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import type { SourceStatus } from '@/services/status/sourceStatus';
import { useBankActions } from './useBankConnect';

// One consent at a time for the whole app: Today and Sources each use this, and a screen left and opened again is a new one.
let starting = false;

/**
 * "Reconnect" (Today, Settings > Sources) and "Renew consent" (a bank's page): one tap starts a new consent at the bank; a second
 * tap while it starts does nothing. Without the bank application (after a restore) it opens the page where that is set up.
 */
export function useReconnect(): (renew: NonNullable<SourceStatus['renew']>) => void {
  const { renew, hasApplication } = useBankActions();
  const router = useRouter();
  const showToast = useOverlay((s) => s.showToast);
  return ({ connectionId, name, country }) => {
    const { demo, lang } = useSession.getState();
    // The demo has no bank: it toasts its action, like the other demo banners.
    if (demo) return showToast(t('reconnect', lang));
    if (starting) return;
    starting = true;
    const start = async () => {
      if (!(await hasApplication())) return router.push('/settings/sources/banks/add');
      showToast(opensInBrowser(name, lang));
      await renew(connectionId, { name, country });
    };
    start()
      .catch((e) => { log.error('bank reconnect failed', String(e)); showToast(t('connecting-failed-try-again', lang)); })
      .finally(() => { starting = false; });
  };
}
