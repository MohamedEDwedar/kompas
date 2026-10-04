import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listSalaryDates } from '@/data/repos/engineInputs';
import { getSetting } from '@/data/repos/settings';
import { cycleContaining, cycleFor } from '@/engine/cycle';
import { lookedUp } from '@/integrations/llm/chat';
import { narrationFor } from '@/integrations/llm/narration';
import { addDays, amsterdamDay } from '@/lib/dateMath';
import { useClock } from '@/lib/clock';
import { useSession } from '@/state/session';
import { qk } from './queryKeys';
import { MODEL_PROSE } from '@/lib/queryMeta';

// Phase 8 Task 9: "Waar ging het geld heen?" outside demo — this cycle against the previous one, worded by the model
// and checked (narration.ts). null when there is no model or the prose failed the check: the screen keeps its
// own numbers. The demo keeps its prototype paragraph.
export function useNarration() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  return useQuery({
    queryKey: [qk.narration, lang, amsterdamDay(now)], meta: MODEL_PROSE,
    enabled: !demo,
    staleTime: 10 * 60_000,
    retry: 0,
    queryFn: async (): Promise<{ text: string; chip: string } | null> => {
      const db = getDb();
      const payday = await getSetting<number>(db, 'payday');
      const salaryDates = await listSalaryDates(db);
      const cycle = cycleFor(payday, now, salaryDates);
      const previous = cycleContaining(payday, addDays(cycle.start, -1), salaryDates);
      const text = await narrationFor(db, cycle, previous, lang);
      return text ? { text, chip: lookedUp(['get_cycle_summary', 'get_movers', 'compare_cycles'], lang) } : null;
    },
  });
}
