import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { itemEditContext } from '@/data/repos/products';
import { qk } from './queryKeys';

// Sheet/ItemEdit outside demo: the stored line's subcategory, alias count and same-named items.
export function useItemEditContext(itemId: number | undefined) {
  return useQuery({ queryKey: [qk.itemEdit, itemId], queryFn: () => itemEditContext(getDb(), itemId as number), enabled: itemId != null });
}
