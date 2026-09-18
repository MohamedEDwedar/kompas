import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listTransactions, type TxRowRaw } from '@/data/repos/transactions';
import { useClock } from '@/lib/clock';
import { relativeDay } from '@/lib/dates';
import { tr } from '@/i18n';
import { useSession, type Lang } from '@/state/session';
import type { TxRowModel } from '@/components/TransactionRow';

export type TransactionFilters = {
  cycleStart?: string;
  cycleEnd?: string;
  search?: string;
  needsReview?: boolean;
  categoryId?: number;
  accountId?: number;
  limit?: number;
};

function initialsOf(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  return words.slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';
}

/**
 * A transaction with no category and no commitment, filed straight from an e-mail/manual source, is the
 * "pending purchase" variant (the demo's bol.com row) — it has no matching bank debit yet, so it renders
 * with the pending/e-mail chips and routes to /purchases/<id> instead of /transactions/<id> (Task 9).
 */
function isPendingPurchase(raw: TxRowRaw): boolean {
  return raw.source === 'manual' && raw.categoryId === null && raw.commitmentId === null;
}

export function mapTxRow(raw: TxRowRaw, now: Date, lang: Lang): TxRowModel {
  const pending = isPendingPurchase(raw);
  return {
    id: raw.id,
    kind: pending ? 'purchase' : 'transaction',
    name: raw.displayName,
    initials: initialsOf(raw.displayName),
    categoryKey: raw.categoryKey,
    categoryLabel: raw.categoryLabel ? tr(raw.categoryLabel, lang) : raw.categoryLabel,
    commitmentLabel: raw.commitmentLabel,
    amountCents: raw.amountCents,
    income: raw.categoryKind === 'income' || (raw.categoryKind == null && raw.amountCents > 0),
    dateLabel: relativeDay(raw.bookingDate, now, lang),
    hasReceipt: raw.receiptId != null,
    needsReview: raw.needsReview,
    pending,
    mail: pending || (raw.externalRef?.startsWith('mail:') ?? false),
    refunded: false,
    klarnaPlan: null,
    accountShort: raw.accountShort || null,
  };
}

export function useTransactions(filters: TransactionFilters = {}) {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    // lang: TxRowModel bakes in translated relativeDay() text. demo/state: same demo dataset switch as
    // useToday's key, so a session-mode change doesn't serve a stale cached result from the other database.
    queryKey: ['transactions', demo, state, lang, filters],
    queryFn: async () => {
      const db = getDb();
      const rows = await listTransactions(db, filters);
      return rows.map((r) => mapTxRow(r, now, lang));
    },
  });
}
