import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listAccounts, type AccountRow } from '@/data/repos/accounts';
import { goalLabelsBySavingsAccount } from '@/data/repos/plan';
import { useSession } from '@/state/session';

export interface AccountsSheetRow extends AccountRow {
  goalLabel: string | null;
}
export interface AccountsSheetModel {
  rows: AccountsSheetRow[];
  totalCents: number;
}

// Accounts sheet (Task 8). Separate from useToday() because it needs the full per-account rows
// (mask, role, goal name) that Today's own model has no reason to carry.
export function useAccountsSheet() {
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: ['accounts-sheet', demo, state],
    queryFn: async (): Promise<AccountsSheetModel> => {
      const db = getDb();
      const [accounts, goalLabels] = await Promise.all([listAccounts(db), goalLabelsBySavingsAccount(db)]);
      const rows = accounts.map((a) => ({ ...a, goalLabel: goalLabels.get(a.id) ?? null }));
      const totalCents = rows.filter((a) => a.inBudget && a.balanceCents != null).reduce((sum, a) => sum + (a.balanceCents ?? 0), 0);
      return { rows, totalCents };
    },
  });
}
