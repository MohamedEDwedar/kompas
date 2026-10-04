import { useEffect, useMemo } from 'react';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listMerchantSuggestedCategories, listTransactionsPage, transactionSummary, type MerchantCategory, type TxCursor, type TxPage, type TxRowRaw } from '@/data/repos/transactions';
import { getPrimaryLiabilityDueDay } from '@/data/repos/plan';
import { useClock } from '@/lib/clock';
import { formatDay, relativeDay } from '@/lib/dates';
import { amsterdamDay, nextMonthlyOccurrence } from '@/lib/dateMath';
import { formatCents } from '@/lib/money';
import { fixedCostLabel, klarnaPlan as klarnaPlanText, payLaterDue } from '@/i18n/compose';
import { trStored, trName } from '@/i18n';
import { useSession, type Lang } from '@/state/session';
import type { TxRowModel } from '@/components/TransactionRow';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';

/** The Transactions list's filters (Performance A: all of them run in SQL, one page at a time). */
export type TransactionFilters = {
  accountId?: number;
  categoryId?: number;
  from?: string;
  to?: string;
  needsReview?: boolean;
  search?: string;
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

// Performance A: the row's display strings are made here, once per page, not per render. The name and category go
// through trName()/trStored(), which remember their answers (src/i18n/index.ts); the day through relativeDay(), which
// builds a date from the months table.
export function mapTxRow(raw: TxRowRaw, now: Date, lang: Lang, ctx: PendingContext = {}, today: string = amsterdamDay(now)): TxRowModel {
  const pending = isPendingPurchase(raw);
  const suggestedCategory = pending ? ctx.suggested?.get(raw.merchantKey) : undefined;
  const categoryKey = suggestedCategory?.key ?? raw.categoryKey;
  const categoryLabelNl = suggestedCategory?.label ?? raw.categoryLabel;
  const klarnaPlan = pending && ctx.klarnaDueDay != null
    ? klarnaPlanText(3, Math.round(Math.abs(raw.amountCents) / 3), formatDay(nextMonthlyOccurrence(ctx.klarnaDueDay, now), 'en'), lang)
    : null;
  const payLaterText = pending && ctx.klarnaDueDay != null ? payLaterDue(formatDay(nextMonthlyOccurrence(ctx.klarnaDueDay, now), 'en'), lang) : null;
  const income = raw.categoryKind === 'income' || (raw.categoryKind == null && raw.amountCents > 0);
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
    // Performance A: the row's display strings are made here, once per data change, not in every render.
    commitmentText: raw.commitmentLabel ? fixedCostLabel(raw.commitmentLabel, lang) : null,
    // Money in always carries its "+" (a refund, a transfer in, a credit not filed as income), so it never reads as spending.
    amountText: formatCents(raw.amountCents, { lang, sign: raw.amountCents > 0 ? 'plus' : 'none' }),
    amountCents: raw.amountCents,
    income,
    dateLabel: relativeDay(raw.bookingDate, now, lang, today),
    bookingDate: raw.bookingDate,
    hasReceipt: raw.receiptId != null,
    receiptId: raw.receiptId,
    needsReview: raw.needsReview,
    pending,
    mail: pending || (raw.externalRef?.startsWith('mail:') ?? false),
    refunded: raw.refunded,
    klarnaPlan,
    payLaterText,
    accountShort: raw.accountShort || null,
  };
}

/** The pending rows' extra context; with `rows`, read only when one of them is a pending purchase. */
export async function pendingContext(db: ReturnType<typeof getDb>, rows?: TxRowRaw[]): Promise<PendingContext> {
  if (rows && !rows.some(isPendingPurchase)) return {};
  const [suggestedRows, klarnaDueDay] = await Promise.all([listMerchantSuggestedCategories(db), getPrimaryLiabilityDueDay(db)]);
  return { suggested: new Map(suggestedRows.map((r) => [r.merchantKey, r])), klarnaDueDay };
}

/** One page of the list, mapped for the screen. */
export interface TxModelPage { rows: TxRowModel[]; next: TxCursor | null }
export async function loadTransactionPage(db: ReturnType<typeof getDb>, filters: TransactionFilters, cursor: TxCursor | null, now: Date, lang: Lang): Promise<TxModelPage> {
  const page: TxPage = await listTransactionsPage(db, { ...filters, lang }, cursor);
  const ctx = await pendingContext(db, page.rows);
  const today = amsterdamDay(now);
  return { rows: page.rows.map((r) => mapTxRow(r, now, lang, ctx, today)), next: page.next };
}

// A screenful of rows: a search keeps reading older years until it has this many or the history ends.
const SEARCH_FILL = 20;

export interface TransactionList {
  /** The loaded pages' rows, newest first; undefined while the first page loads. */
  data: TxRowModel[] | undefined;
  /** Whether the account (or the whole database) has any transaction at all; undefined while unknown. */
  any: boolean | undefined;
  /** Rows still to check, for the "To check · n" chip (the whole account, not only the loaded pages). */
  reviewCount: number;
  /** More rows (or, for a search, more history to look through) wait: a search with none yet is not "nothing found". */
  hasNextPage: boolean;
  fetchNextPage: () => void;
}

/**
 * Performance A: the list pages by keyset (booking_date DESC, id DESC), 150 rows and whole days a page, with the
 * search and the "To check" filter in SQL; only the loaded pages are mapped. The header's count and "anything at
 * all" come from one COUNT query.
 */
export function useTransactions(filters: TransactionFilters = {}): TransactionList {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const pages = useInfiniteQuery({
    // lang: TxRowModel bakes in translated relativeDay() text. demo/state: same demo dataset switch as
    // useToday's key, so a session-mode change doesn't serve a stale cached result from the other database.
    queryKey: [qk.transactions, demo, state, lang, filters], meta: FORMATTED,
    initialPageParam: null as TxCursor | null,
    queryFn: ({ pageParam }) => loadTransactionPage(getDb(), filters, pageParam, now, lang),
    getNextPageParam: (last: TxModelPage) => last.next ?? undefined,
    // A new search keeps the old rows on screen until its first page is in (no flash of an empty list).
    placeholderData: keepPreviousData,
  });
  const summary = useQuery({
    queryKey: [qk.transactionSummary, demo, state, filters.accountId ?? null],
    queryFn: () => transactionSummary(getDb(), { accountId: filters.accountId }),
  });
  const data = useMemo(() => pages.data?.pages.flatMap((p) => p.rows), [pages.data]);
  const { hasNextPage, isFetchingNextPage, isPlaceholderData, fetchNextPage } = pages;
  const more = useMemo(() => () => { if (hasNextPage && !isFetchingNextPage) void fetchNextPage(); }, [hasNextPage, isFetchingNextPage, fetchNextPage]);
  // A search page looks through one year of history (listTransactionsPage): while the matches found so far do not
  // fill a screen, the next year is read on its own, one short query at a time.
  const short = !!filters.search && !isPlaceholderData && (data?.length ?? 0) < SEARCH_FILL;
  useEffect(() => { if (short && hasNextPage && !isFetchingNextPage) void fetchNextPage(); }, [short, hasNextPage, isFetchingNextPage, fetchNextPage, data]);
  return { data, any: summary.data?.any, reviewCount: summary.data?.reviewCount ?? 0, hasNextPage: !!hasNextPage, fetchNextPage: more };
}
