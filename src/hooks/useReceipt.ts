import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { getReceipt } from '@/data/repos/receipts';

export function useReceipt(id: number) {
  return useQuery({
    queryKey: ['receipt', id],
    queryFn: () => getReceipt(getDb(), id),
  });
}
