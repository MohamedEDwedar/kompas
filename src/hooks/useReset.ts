import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { requestReschedule } from '@/services/notifications/Scheduler';
import { useSession } from '@/state/session';
import { resetArea, resetEverything, type ResetArea } from '@/services/reset';
import { invalidateAll } from './queryKeys';

/** Settings → Reset data: clears one area or everything, then every cached query refetches. Rejects when a step fails. */
export function useReset() {
  const client = useQueryClient();
  return useCallback(async (area: ResetArea | 'all'): Promise<void> => {
    if (area === 'all') await resetEverything(getDb());
    else await resetArea(getDb(), area);
    if (!useSession.getState().demo) requestReschedule(getDb); // the reminders that went leave the phone's schedule too
    await invalidateAll(client);
  }, [client]);
}
