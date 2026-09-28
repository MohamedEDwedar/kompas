import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listTransactions, listMerchantSuggestedCategories, type TxRowRaw, type MerchantCategory } from '@/data/repos/transactions';
import { getPrimaryLiabilityDueDay } from '@/data/repos/plan';
import { useClock } from '@/lib/clock';
import { relativeDay, formatDay } from '@/lib/dates';
import { nextMonthlyOccurrence } from '@/lib/dateMath';
import { klarnaPlan as klarnaPlanText } from '@/i18n/compose';
import { trStored, trName } from '@/i18n';
import { useSession, type Lang } from '@/state/session';
import type { TxRowModel } from '@/components/TransactionRow';
import { FORMATTED } from '@/lib/queryMeta';

export type TransactionFilters = {
  cycleStart?: string;
  cycleEnd?: string;
  search?: string;
  needsReview?: boolean;
  categoryId?: number;
  accountId?: number;
  limit?: number;
};

// prototype/parts/7-js.html:81 `initials()`: truncate at the first "·" or "," (a row's l2 separator,
// not part of the name) before splitting on whitespace — without it "Huur · Woningstichting" reads its
// middot as its own one-letter "word" ("H·" instead of "H").
function initialsOf(name: string): string {
  const words = name.replace(/[·,].*$/, '').split(/\s+/).filter(Boolean);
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

// A pending purchase's category and instalment-plan text (Task 9): neither is stored on the transaction
// itself yet (no categoryId — see isPendingPurchase's comment — and no per-purchase instalment-plan
// table, fixture.ts: "Phase 6 moves it"), so both are derived from real data that IS there: the
// merchant's rule-suggested category, and the demo's one active liability's dueDay (Klarna's fixed
// "pay in 3" plan, so the per-part amount is this purchase's own amount / 3).
export interface PendingContext { suggested?: Map<string, MerchantCategory>; klarnaDueDay?: number | null }

export function mapTxRow(raw: TxRowRaw, now: Date, lang: Lang, ctx: PendingContext = {}): TxRowModel {
  const pending = isPendingPurchase(raw);
  const suggestedCategory = pending ? ctx.suggested?.get(raw.merchantKey) : undefined;
  const categoryKey = suggestedCategory?.key ?? raw.categoryKey;
  const categoryLabelNl = suggestedCategory?.label ?? raw.categoryLabel;
  const klarnaPlan = pending && ctx.klarnaDueDay != null
    ? klarnaPlanText(3, Math.round(Math.abs(raw.amountCents) / 3), formatDay(nextMonthlyOccurrence(ctx.klarnaDueDay, now), 'en'), lang)
    : null;
  return {
    id: raw.id,
    kind: pending ? 'purchase' : 'transaction',
    // Most display names are proper nouns (trName() passes them through unchanged, "Action" included) but a
    // commitment-style compound like "Huur · Woningstichting" has a real dictionary entry ("Rent · Housing
    // association") and must translate like any other row text.
    name: trName(raw.displayName, lang),
    merchantKey: raw.merchantKey,
    searchHaystack: `${raw.displayName} ${raw.descriptionRaw}`.toLowerCase(),
    initials: initialsOf(raw.displayName),
    categoryKey,
    categoryLabel: categoryLabelNl ? trStored(categoryLabelNl, lang) : categoryLabelNl,
    commitmentLabel: raw.commitmentLabel,
    amountCents: raw.amountCents,
    income: raw.categoryKind === 'income' || (raw.categoryKind == null && raw.amountCents > 0),
    dateLabel: relativeDay(raw.bookingDate, now, lang),
    hasReceipt: raw.receiptId != null,
    receiptId: raw.receiptId,
    needsReview: raw.needsReview,
    pending,
    mail: pending || (raw.externalRef?.startsWith('mail:') ?? false),
    refunded: raw.refunded,
    klarnaPlan,
    accountShort: raw.accountShort || null,
  };
}

export async function pendingContext(db: ReturnType<typeof getDb>): Promise<PendingContext> {
  const [suggestedRows, klarnaDueDay] = await Promise.all([listMerchantSuggestedCategories(db), getPrimaryLiabilityDueDay(db)]);
  return { suggested: new Map(suggestedRows.map((r) => [r.merchantKey, r])), klarnaDueDay };
}

export function useTransactions(filters: TransactionFilters = {}) {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    // lang: TxRowModel bakes in translated relativeDay() text. demo/state: same demo dataset switch as
    // useToday's key, so a session-mode change doesn't serve a stale cached result from the other database.
    queryKey: ['transactions', demo, state, lang, filters], meta: FORMATTED,
    queryFn: async () => {
      const db = getDb();
      const [rows, ctx] = await Promise.all([listTransactions(db, filters), pendingContext(db)]);
      return rows.map((r) => mapTxRow(r, now, lang, ctx));
    },
  });
}
