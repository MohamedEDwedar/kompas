import { useMutation, useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { changeCategory } from '@/data/repos/rules';
import { invalidate } from './queryKeys';

// CategoryPicker's save outside demo (Phase 1 Task 7): a manual category, the merchant's manual rule and,
// with the switch on, the merchant's earlier rule/LLM rows. Every screen that shows categories refetches.
export function useSetCategory() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (v: { txId: number; categoryId: number; applyToEarlier: boolean }) => changeCategory(getDb(), v),
    onSuccess: () => invalidate(client, 'setCategory'),
  });
}
