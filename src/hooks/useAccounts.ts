import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listAccounts, type AccountRow } from '@/data/repos/accounts';
import { goalLabelsBySavingsAccount } from '@/data/repos/plan';
import { useSession } from '@/state/session';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';

export interface AccountsSheetRow extends AccountRow {
  goalLabel: string | null;
}
export interface AccountsSheetModel {
  rows: AccountsSheetRow[];
  totalCents: number;
}

// prototype/parts/5b-extra-sheets.html:7-9 lists in-budget accounts first, excluded ones last (ABN
// betaal, bunq, then ABN spaar "telt niet mee"). listAccounts() orders by id, which only reproduces
// that order by coincidence of the demo fixture's own account ids (1, 2=savings, 3) — sort explicitly
// here, a pure function so it's testable without a db, rather than relying on insertion order (and
// never by renumbering the fixture to fake it).
export function orderAccountRows(accounts: AccountRow[], goalLabels: Map<number, string>): AccountsSheetRow[] {
  return accounts
    .map((a) => ({ ...a, goalLabel: goalLabels.get(a.id) ?? null }))
    .sort((a, b) => Number(b.inBudget) - Number(a.inBudget) || a.id - b.id);
}

// Accounts sheet (Task 8). Separate from useToday() because it needs the full per-account rows
// (mask, role, goal name) that Today's own model has no reason to carry.
export function useAccountsSheet() {
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const lang = useSession((s) => s.lang);
  return useQuery({
    queryKey: [qk.accountsSheet, demo, state, lang], meta: FORMATTED,
    queryFn: async (): Promise<AccountsSheetModel> => {
      const db = getDb();
      const [accounts, goalLabels] = await Promise.all([listAccounts(db), goalLabelsBySavingsAccount(db)]);
      const rows = orderAccountRows(accounts, goalLabels);
      const totalCents = rows.filter((a) => a.inBudget && a.balanceCents != null).reduce((sum, a) => sum + (a.balanceCents ?? 0), 0);
      return { rows, totalCents };
    },
  });
}

// Phase 5: Transactions' Rekening chip — every account with its short name (outside demo).
export function useAccountList() {
  const demo = useSession((s) => s.demo);
  return useQuery({ queryKey: [qk.accountList], queryFn: () => listAccounts(getDb()), enabled: !demo });
}
