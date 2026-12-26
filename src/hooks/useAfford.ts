import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { demoAffordView, demoSplit, type AffordFrame } from '@/data/demo/afford';
import { getDb } from '@/data/db';
import { loadAffordFacts } from '@/data/repos/afford';
import { affordAnswer, affordView, yourShare, type AffordResult, type AffordSplit, type AffordView, type SplitChoice } from '@/engine/afford';
import type { RunningPlan } from '@/engine/savings';
import { planOfThing } from '@/engine/wishlist';
import { useClock } from '@/lib/clock';
import { amsterdamDay } from '@/lib/dates';
import { log } from '@/lib/log';
import { useSession } from '@/state/session';
import { qk } from './queryKeys';

/**
 * What the answers are worked out from. There is no view while the figures are being read, are being read again after a change, or could not be read: an answer
 * from old figures could be a wrong yes. `retry` reads them again.
 */
export type AffordState = { status: 'loading' | 'error'; view?: undefined; split: null; retry: () => void } | { status: 'ready'; view: AffordView; split: AffordSplit | null; retry: () => void };

/** One read for every day, every amount and every wish: `on`, the day of buying, is worked out in memory. `frame`: a frame of the demo. */
export function useAffordView(on: string | null, frame?: AffordFrame): AffordState {
  const now = useClock();
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const q = useQuery({
    queryKey: [qk.afford, demo, amsterdamDay(now)], enabled: !demo,
    queryFn: async () => { try { return await loadAffordFacts(getDb(), now); } catch (e) { log.error('afford.read failed', e instanceof Error ? e.name : 'Error'); throw e; } },
  });
  const { refetch } = q;
  const facts = q.isSuccess && (q.fetchStatus === 'idle' || !q.isStale) ? q.data : undefined, failed = q.isError && !q.isFetching;
  return useMemo((): AffordState => {
    const retry = () => { void refetch(); };
    if (demo) return { status: 'ready', view: demoAffordView(on, frame ?? (state === 'saving' ? 'saving' : undefined)), split: demoSplit(frame), retry };
    if (!facts) return { status: failed ? 'error' : 'loading', split: null, retry };
    return { status: 'ready', view: affordView(facts, on), split: facts.split, retry };
  }, [demo, state, frame, on, facts, failed, refetch]);
}

/** The answer for an amount, null while there is none to give. `thing`: the goal of its own saving plan, or its name, by which that plan is found (C-72). */
export function useAffordAnswer(a: AffordState, amountCents: number | null, choice: SplitChoice | null = null, thing: number | string | null = null): { result: AffordResult; yourCents: number; fellBack: boolean; saving?: RunningPlan } | null {
  return useMemo(() => {
    if (!a.view?.ready || amountCents == null) return null;
    const mine = yourShare(amountCents, choice, a.split), { plans } = a.view;
    const saving = typeof thing === 'string' ? planOfThing(plans, thing, mine.cents) : plans.find((p) => p.id === thing);
    const result = affordAnswer(a.view, { yourCents: mine.cents, fullCents: amountCents, saving });
    return result && { result, yourCents: mine.cents, fellBack: mine.fellBack, saving };
  }, [a, amountCents, choice, thing]);
}
