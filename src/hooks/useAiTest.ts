import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { runEval, type EvalResult } from '@/integrations/llm/eval';
import { getTaskConfig, ModelError, type ModelErrorCode } from '@/integrations/model';
import { useSession } from '@/state/session';
import { qk } from './queryKeys';

export type AiTestState =
  | { state: 'running' }
  | { state: 'error'; code: ModelErrorCode }
  | { state: 'done'; config: { providerId: string; model: string }; result: EvalResult };

// AiTest outside demo: runs the categorise eval once per opening of the sheet (never cached across openings).
export function useAiTest(): AiTestState {
  const demo = useSession((s) => s.demo);
  const q = useQuery({
    queryKey: [qk.aiTest],
    enabled: !demo,
    gcTime: 0,
    retry: 0,
    queryFn: async () => {
      const db = getDb();
      const cfg = await getTaskConfig(db, 'categorise');
      if (!cfg) throw new ModelError('not-configured');
      return { config: { providerId: cfg.providerId, model: cfg.model }, result: await runEval(db, 'categorise') };
    },
  });
  if (q.error) return { state: 'error', code: q.error instanceof ModelError ? q.error.code : 'network' };
  if (!q.data) return { state: 'running' };
  return { state: 'done', ...q.data };
}
