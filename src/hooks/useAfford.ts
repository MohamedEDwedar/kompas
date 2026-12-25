import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AffordFrame } from '@/data/demo/afford';
import type { AffordResult, AffordSplit, AffordView, RunningPlan, SplitChoice } from '@/engine/afford';

export type AffordState = { status: 'loading' | 'error'; view?: undefined; split: null; retry: () => void } | { status: 'ready'; view: AffordView; split: AffordSplit | null; retry: () => void };
export function useAffordView(_on: string | null, _frame?: AffordFrame): AffordState {
  useQuery({ queryKey: ['stub'], queryFn: async () => null });
  return useMemo(() => ({ status: 'loading' as const, split: null, retry: () => undefined }), []);
}
export const useAffordAnswer = (_a: AffordState, _amountCents: number | null, _choice: SplitChoice | null = null, _goalId: number | null = null): { result: AffordResult; yourCents: number; fellBack: boolean; saving?: RunningPlan } | null => null;
