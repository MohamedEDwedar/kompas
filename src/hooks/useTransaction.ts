import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { getTransaction } from '@/data/repos/transactions';
import { useClock } from '@/lib/clock';
import { useSession } from '@/state/session';
import type { TxRowModel } from '@/components/TransactionRow';
import { mapTxRow } from './useTransactions';

export interface TxDetailModel extends TxRowModel {
  accountName: string;
  accountIbanMasked: string;
  counterpartyName: string | null;
  counterpartyIban: string | null;
  valueDate: string | null;
  descriptionRaw: string;
}

export function useTransaction(id: number) {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: ['transaction', demo, state, lang, id],
    queryFn: async (): Promise<TxDetailModel | null> => {
      const db = getDb();
      const raw = await getTransaction(db, id);
      if (!raw) return null;
      return {
        ...mapTxRow(raw, now, lang),
        accountName: raw.accountName,
        accountIbanMasked: raw.accountIbanMasked,
        counterpartyName: raw.counterpartyName,
        counterpartyIban: raw.counterpartyIban,
        valueDate: raw.valueDate,
        descriptionRaw: raw.descriptionRaw,
      };
    },
  });
}
