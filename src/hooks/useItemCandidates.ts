// Sheet/AddItem: what the typed words may mean, from the owner's own purchases (names in any language, recent first). One
// debounced query per pause in typing; the previous answer stays until the next arrives, so the list never blinks.
import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { qk } from './queryKeys';
import { getDb } from '@/data/db';
import { candidateViews, type CandidateView } from '@/services/shopping/candidates';
import { useSession } from '@/state/session';

const PAUSE_MS = 150;

export function useItemCandidates(typed: string): CandidateView[] {
  const demo = useSession((s) => s.demo);
  const [words, setWords] = useState(typed.trim());
  useEffect(() => {
    const timer = setTimeout(() => setWords(typed.trim()), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [typed]);
  const q = useQuery({ queryKey: [qk.listCandidates, words], enabled: !demo && words.length > 0, placeholderData: keepPreviousData, queryFn: () => candidateViews(getDb(), words) });
  return !demo && words.length > 0 ? q.data ?? [] : [];
}
