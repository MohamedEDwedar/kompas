import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { resolvePeriod, THIS_PERIOD } from '@/engine/period';
import { lookedUp } from '@/integrations/llm/chat';
import { narrationFor } from '@/integrations/llm/narration';
import { amsterdamDay } from '@/lib/dateMath';
import { useClock } from '@/lib/clock';
import { usePeriod } from '@/state/period';
import { useSession } from '@/state/session';
import { periodAnalytics } from './analyticsInput';
import { qk } from './queryKeys';
import { periodEnv } from './useResolvedPeriod';
import { MODEL_PROSE } from '@/lib/queryMeta';

// Phase 8 Task 9: "Waar ging het geld heen?" outside demo — this cycle against the same days of the previous one, worded by the model
// and checked (narration.ts). null when there is no model or the prose failed the check: the screen keeps its
// own numbers. The demo keeps its prototype paragraph. It is about the current period only, so under another one the
// model is not asked; `wanted` false holds it back too (a link whose period is still to be opened).
export function useNarration(wanted = true) {
  const client = useQueryClient();
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const current = usePeriod((s) => s.sel.kind === 'cycle' && s.sel.offset === 0);
  return useQuery({
    queryKey: [qk.narration, lang, amsterdamDay(now)], meta: MODEL_PROSE,
    enabled: !demo && wanted && current,
    staleTime: 10 * 60_000,
    retry: 0,
    queryFn: async (): Promise<{ text: string; chip: string } | null> => {
      const db = getDb();
      const env = await periodEnv(db, now);
      const p = resolvePeriod(THIS_PERIOD, env);
      // The rows above the summary read the same input: one load for both.
      const input = await periodAnalytics(client, db, p, { demo, state, payday: env.payday, salaryDates: env.salaryDates });
      const text = await narrationFor(db, p, lang, undefined, input);
      return text ? { text, chip: lookedUp(['get_cycle_summary', 'get_movers', 'compare_cycles'], lang) } : null;
    },
  });
}
