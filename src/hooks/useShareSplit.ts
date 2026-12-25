import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isNull } from 'drizzle-orm';
import { getDb, type Db } from '@/data/db';
import { shareMembers } from '@/data/schema';
import { mainIncomeCents, setMyIncome, setSplit, type SplitInput } from '@/data/repos/split';
import { getHousehold } from '@/sharing/repo';
import { useSession } from '@/state/session';
import { invalidate, qk } from './queryKeys';

// Sheet/ShareSplit: the household's roster with the incomes entered for splitting, and the one write that marks a cost shared.
export interface SplitSetup { me: string; /** The main income source per month: what my income for splitting starts from. */ mainIncomeCents: number | null; members: { id: string; name: string; color: string; splitIncomeCents: number | null }[] }

/** The prototype's Mohamed and Sara: Sara's income is what makes By income read 52 / 48 on € 54,95. */
export const DEMO_SETUP: SplitSetup = {
  me: 'me',
  mainIncomeCents: 285000,
  members: [{ id: 'me', name: 'Mohamed', color: 'brand', splitIncomeCents: 285000 }, { id: 'sara', name: 'Sara', color: 'vers', splitIncomeCents: 263100 }],
};

export async function loadSplitSetup(db: Db): Promise<SplitSetup | null> {
  const h = await getHousehold(db);
  if (!h) return null;
  const rows = await db.select({ id: shareMembers.id, name: shareMembers.name, color: shareMembers.color, splitIncomeCents: shareMembers.splitIncomeCents }).from(shareMembers).where(isNull(shareMembers.removedAt)).orderBy(shareMembers.joinedAt);
  return { me: h.myMemberId, mainIncomeCents: await mainIncomeCents(db), members: rows };
}

export function useShareSplitSetup() {
  const demo = useSession((s) => s.demo);
  return useQuery({ queryKey: [qk.shareSplitSetup, demo], queryFn: async (): Promise<SplitSetup | null> => (demo ? DEMO_SETUP : loadSplitSetup(getDb())) });
}

/** Saves the split and, when it changed, my own income for splitting (a member never writes another's). */
export function useSaveSplit() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (v: { input: SplitInput; income?: number }) => {
      const db = getDb();
      const now = new Date();
      if (v.income != null) await setMyIncome(db, v.income, now);
      return setSplit(db, v.input, now);
    },
    onSuccess: () => invalidate(client, 'splitEdit'),
  });
}

/** Saves only my own income for splitting (the Shared costs sheet): it travels to the others as part of my roster record. */
export function useSaveIncome() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (cents: number) => setMyIncome(getDb(), cents, new Date()),
    onSuccess: () => invalidate(client, 'splitEdit'),
  });
}

