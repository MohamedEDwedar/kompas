import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { getClock } from '@/lib/clock';
import { log, safeErr } from '@/lib/log';
import { requestLazy } from '@/services/translate/lazy';
import type { ReadItem } from '@/services/translate/read';
import { useSession } from '@/state/session';
import { invalidate } from './queryKeys';

/**
 * The texts this page shows without a translation are asked for, and the page reads again when one was stored. For the page
 * that shows them only, never for a query other pages use: opening one would send the texts of another.
 */
export function useTranslateMissing(missing: ReadItem[] | undefined): void {
  const client = useQueryClient();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  useEffect(() => {
    if (demo || !missing?.length) return;
    requestLazy(getDb(), missing, { lang, now: getClock()() })
      .then((stored) => (stored ? invalidate(client, ['translations']) : undefined))
      .catch((e: unknown) => log.warn('translate.page failed', safeErr(e)));
  }, [missing, lang, demo, client]);
}
