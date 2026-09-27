import { useMutation, useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { acknowledge } from '@/data/repos/alerts';
import { muteFor24h } from '@/data/repos/settings';
import { useClock } from '@/lib/clock';
import { requestReschedule } from '@/services/notifications/Scheduler';

// Inbox writes (Phase 6a Task 9): a pressed alert is read; a long press mutes non-critical notifications 24 h.
export function useAcknowledgeAlert() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => acknowledge(getDb(), id, new Date()),
    onSuccess: () => { void client.invalidateQueries({ queryKey: ['inbox'] }); void client.invalidateQueries({ queryKey: ['inboxUnread'] }); },
  });
}

export function useMuteNotifications() {
  const now = useClock();
  return useMutation({
    mutationFn: async () => {
      const until = await muteFor24h(getDb(), now);
      requestReschedule(getDb);
      return until;
    },
  });
}
