import { useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getDb, type Db } from '@/data/db';
import { t } from '@/i18n';
import { getClock } from '@/lib/clock';
import { log } from '@/lib/log';
import { loadBalance } from '@/sharing/settle';
import { askAboutPayments } from '@/sharing/settleUp';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { invalidate } from './queryKeys';
import { balanceText } from './useBalanceLine';

/**
 * Runs an answer about money between members, one at a time: a second tap while the first is still busy does nothing. What changed is read again before the
 * message, which is the one `run` gives, or else what the balance is now.
 */
export function useAnswer(): (run: (db: Db, now: Date) => Promise<string | void>) => Promise<void> {
  const client = useQueryClient();
  const lang = useSession((s) => s.lang);
  const showToast = useOverlay((s) => s.showToast);
  const busy = useRef(false); // set at once: a second tap comes before the next render
  return async (run) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const db = getDb(), now = getClock()();
      const said = await run(db, now);
      await askAboutPayments(db, now); // the Inbox asks the same: what is answered here is answered there
      await invalidate(client, 'settleUp');
      showToast(said ?? balanceText(await loadBalance(db, now), lang));
    } catch (e) {
      log.warn('share: answer failed', { error: e instanceof Error ? e.name : 'error' });
      showToast(t('couldn-t-save-try-again', lang));
    } finally { busy.current = false; }
  };
}
