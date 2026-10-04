import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listSenders } from '@/data/repos/senders';
import { useSession } from '@/state/session';
import { qk } from './queryKeys';

// Inbox → E-mail → Proposed: the mail senders discovery found, waiting to be added or blocked (a privacy choice, not a data confirm).
export const useProposedSenders = () => {
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({ queryKey: [qk.proposedSenders, demo, state], queryFn: () => listSenders(getDb(), demo) });
};
