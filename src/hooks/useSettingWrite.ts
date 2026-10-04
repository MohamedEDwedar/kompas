import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { setSetting } from '@/data/repos/settings';
import { requestReschedule } from '@/services/notifications/Scheduler';
import { useSession } from '@/state/session';
import { invalidate, type WriteKind } from './queryKeys';

/**
 * One settings write for screens and sheets: the value is stored, the queries that read it refetch (`kind`, default
 * 'settings') and, outside demo, the notification schedule is rebuilt when `reschedule` is set. Resolves once stored.
 */
export function useSettingWrite() {
  const client = useQueryClient();
  return useCallback(
    async (key: string, value: unknown, opts: { kind?: WriteKind; reschedule?: boolean } = {}): Promise<void> => {
      await setSetting(getDb(), key, value);
      await invalidate(client, opts.kind ?? 'settings');
      if (opts.reschedule && !useSession.getState().demo) requestReschedule(getDb);
    },
    [client],
  );
}
