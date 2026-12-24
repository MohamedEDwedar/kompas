import { useMutation, useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { acknowledge } from '@/data/repos/alerts';
import { answerQuestion } from '@/services/alerts/answers';
import { muteFor24h } from '@/data/repos/settings';
import { useClock } from '@/lib/clock';
import { useSession } from '@/state/session';
import { requestReschedule } from '@/services/notifications/Scheduler';
import { invalidate, qk } from './queryKeys';
import { markReadInCache } from './useInbox';

// Inbox writes (Phase 6a Task 9): a pressed alert is read; a long press mutes non-critical notifications 24 h.
export function useAcknowledgeAlert() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => acknowledge(getDb(), id, new Date()),
    // Performance A: the row turns read in the cached pages (it moves under "Earlier"); only the counts refetch.
    onSuccess: (_r, id) => {
      markReadInCache(client, id);
      void invalidate(client, 'acknowledgeAlert', [qk.inbox]);
    },
  });
}

export function useMuteNotifications() {
  const now = useClock();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const until = await muteFor24h(getDb(), now);
      if (!useSession.getState().demo) requestReschedule(getDb);
      return until;
    },
    onSuccess: () => { void invalidate(client, 'muteNotifications'); },
  });
}

// Task 8b and Jev everywhere: an Inbox question's answer (src/services/alerts/answers.ts). The pay-later Yes moves the
// merchant's rows to Openstaand and may add a liability; the others update a fixed cost, a refund, a wish or a debt —
// they touch transactions, Plan and Today, so everything refetches.
export function useAnswerQuestion() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (v: { alertId: number; yes: boolean }) => answerQuestion(getDb(), v.alertId, v.yes, new Date()),
    onSuccess: () => {
      if (!useSession.getState().demo) requestReschedule(getDb); // "Yes, end it" drops the cost's pending reminders
      return invalidate(client, 'answerQuestion');
    },
  });
}
