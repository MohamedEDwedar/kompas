import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { getTransaction, getTransactionByHash } from '@/data/repos/transactions';
import { useClock } from '@/lib/clock';
import { useSession } from '@/state/session';
import { nextMonthlyOccurrence } from '@/lib/dateMath';
import type { TxRowModel } from '@/components/TransactionRow';
import { mapTxRow, pendingContext } from './useTransactions';

export interface TxDetailModel extends TxRowModel {
  accountName: string;
  accountIbanMasked: string;
  counterpartyName: string | null;
  counterpartyIban: string | null;
  valueDate: string | null;
  descriptionRaw: string;
  // Pending-purchase-only (PurchasePlan card, Task 9); null for every other variant.
  klarnaInstalments: number | null;
  klarnaPerInstalmentCents: number | null;
  klarnaNextDate: string | null;
}

// Route params can be a numeric id (in-app navigation) or a dedupeHash (routes.json's demo links,
// which stay stable across a reseed) — app/(tabs)/transactions/[id].tsx and app/purchases/[id].tsx
// both pass their raw `id` param straight through.
export function useTransaction(idOrHash: string | number) {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: ['transaction', demo, state, lang, idOrHash],
    queryFn: async (): Promise<TxDetailModel | null> => {
      const db = getDb();
      const asNumber = Number(idOrHash);
      const [raw, ctx] = await Promise.all([
        Number.isFinite(asNumber) && String(idOrHash).trim() !== ''
          ? getTransaction(db, asNumber)
          : getTransactionByHash(db, String(idOrHash)),
        pendingContext(db),
      ]);
      if (!raw) return null;
      const row = mapTxRow(raw, now, lang, ctx);
      const klarnaDueDay = ctx.klarnaDueDay ?? null;
      return {
        ...row,
        accountName: raw.accountName,
        accountIbanMasked: raw.accountIbanMasked,
        counterpartyName: raw.counterpartyName,
        counterpartyIban: raw.counterpartyIban,
        valueDate: raw.valueDate,
        descriptionRaw: raw.descriptionRaw,
        klarnaInstalments: row.pending && klarnaDueDay != null ? 3 : null,
        klarnaPerInstalmentCents: row.pending && klarnaDueDay != null ? Math.round(Math.abs(raw.amountCents) / 3) : null,
        klarnaNextDate: row.pending && klarnaDueDay != null ? nextMonthlyOccurrence(klarnaDueDay, now) : null,
      };
    },
  });
}
