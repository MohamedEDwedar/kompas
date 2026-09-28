import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { clearReview } from '@/data/repos/transactions';
import { useSession } from '@/state/session';
import { log } from '@/lib/log';
import { invalidate } from './queryKeys';

// Phase 1: an LLM category between 0.7 and 0.85 shows the "?" chip once; opening the categorised row's
// detail clears it. Uncategorised rows keep asking. The demo's review rows are fixture state, never changed.
export function useClearReview(tx: { id: number; kind: string; needsReview: boolean; categoryKey: string | null } | null | undefined) {
  const demo = useSession((s) => s.demo);
  const client = useQueryClient();
  const due = !!tx && !demo && tx.kind === 'transaction' && tx.needsReview && tx.categoryKey != null;
  const id = tx?.id;
  useEffect(() => {
    if (!due || id == null) return;
    clearReview(getDb(), id)
      .then(() => invalidate(client, 'clearReview'))
      .catch((e) => log.warn('clearReview failed', String(e)));
  }, [due, id, client]);
}
