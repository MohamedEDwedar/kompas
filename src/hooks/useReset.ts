import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { resetArea, resetEverything, type ResetArea } from '@/services/reset';
import { invalidateAll } from './queryKeys';

/** Settings → Reset data: clears one area or everything, then every cached query refetches. Rejects when a step fails. */
export function useReset() {
  const client = useQueryClient();
  return useCallback(async (area: ResetArea | 'all'): Promise<void> => {
    if (area === 'all') await resetEverything(getDb());
    else await resetArea(getDb(), area);
    await invalidateAll(client);
  }, [client]);
}
