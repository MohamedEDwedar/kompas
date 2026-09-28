import { and, asc, desc, eq, gte, inArray, isNull, like, lt, lte, notLike, or, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { accounts, categories, commitments, merchantRules, transactions } from '../schema';
import { addDays } from '@/lib/dateMath';
import type { MatchCandidate } from '@/match/receipt';
import { maskIban, shortName } from './accounts';

export interface TxRowRaw {
  id: number;
  bookingDate: string;
  amountCents: number;
  displayName: string;
  descriptionRaw: string;
  merchantKey: string;
  categoryId: number | null;
  categoryKey: string | null;
  categoryLabel: string | null;
  categoryKind: string | null;
  commitmentId: number | null;
  commitmentLabel: string | null;
  receiptId: number | null;
  needsReview: boolean;
  refunded: boolean;
  externalRef: string | null;
  source: 'camt' | 'enablebanking' | 'manual';
  accountId: number;
  accountShort: string;
  incomeSourceId: number | null;
}

export interface TxDetailRaw extends TxRowRaw {
  valueDate: string | null;
  counterpartyName: string | null;
  counterpartyIban: string | null;
  accountName: string;
  accountRole: 'current' | 'savings';
  accountIbanMasked: string;
}

const ROW_COLUMNS = {
  id: transactions.id,
  bookingDate: transactions.bookingDate,
  amountCents: transactions.amountCents,
  displayName: transactions.displayName,
  descriptionRaw: transactions.descriptionRaw,
  merchantKey: transactions.merchantKey,
  categoryId: transactions.categoryId,
  categoryKey: categories.key,
  categoryLabel: categories.name,
  categoryKind: categories.kind,
  commitmentId: transactions.commitmentId,
  // Only a confirmed commitment labels its transactions ("vaste last Disney+"); an unconfirmed candidate
  // (Disney+ in the demo, still waiting in Plan > Te bevestigen) doesn't yet — 7-js.html's TX rows show
  // Disney+ with no second line, only the review "?".
  commitmentLabel: sql<string | null>`case when ${commitments.confirmed} = 1 then ${commitments.label} end`,
  receiptId: transactions.receiptId,
  needsReview: transactions.needsReview,
  refundedAt: transactions.refundedAt,
  externalRef: transactions.externalRef,
  source: transactions.source,
  accountId: transactions.accountId,
  incomeSourceId: transactions.incomeSourceId,
  accountName: accounts.name,
  accountRole: accounts.role,
  accountIban: accounts.iban,
} as const;

function toRow(r: Record<string, unknown>): TxRowRaw {
  const accountName = (r.accountName as string) ?? '';
  return {
    id: r.id as number,
    bookingDate: r.bookingDate as string,
    amountCents: r.amountCents as number,
    displayName: (r.displayName as string | null) ?? (r.descriptionRaw as string),
    descriptionRaw: r.descriptionRaw as string,
    merchantKey: r.merchantKey as string,
    categoryId: r.categoryId as number | null,
    categoryKey: (r.categoryKey as string | null) ?? null,
    categoryLabel: (r.categoryLabel as string | null) ?? null,
    categoryKind: (r.categoryKind as string | null) ?? null,
    commitmentId: r.commitmentId as number | null,
    commitmentLabel: (r.commitmentLabel as string | null) ?? null,
    receiptId: r.receiptId as number | null,
    needsReview: !!r.needsReview,
    refunded: r.refundedAt != null,
    externalRef: (r.externalRef as string | null) ?? null,
    source: r.source as TxRowRaw['source'],
    accountId: r.accountId as number,
    accountShort: shortName(accountName),
    incomeSourceId: (r.incomeSourceId as number | null) ?? null,
  };
}

export async function listTransactions(
  db: Db,
  f: {
    cycleStart?: string;
    cycleEnd?: string;
    search?: string;
    needsReview?: boolean;
    categoryId?: number;
    accountId?: number;
    /** Phase 8 (chat): the shown name only — never the raw description, which stays on the device. */
    nameSearch?: string;
    /** Phase 8 (chat): the size of the amount, whatever its sign. */
    minAbsCents?: number;
    maxAbsCents?: number;
    limit?: number;
  } = {},
): Promise<TxRowRaw[]> {
  const where = [
    f.cycleStart ? gte(transactions.bookingDate, f.cycleStart) : undefined,
    f.cycleEnd ? lte(transactions.bookingDate, f.cycleEnd) : undefined,
    f.needsReview !== undefined ? eq(transactions.needsReview, f.needsReview ? 1 : 0) : undefined,
    f.categoryId !== undefined ? eq(transactions.categoryId, f.categoryId) : undefined,
    f.accountId !== undefined ? eq(transactions.accountId, f.accountId) : undefined,
    f.nameSearch ? like(transactions.displayName, `%${f.nameSearch}%`) : undefined,
    f.minAbsCents !== undefined ? sql`abs(${transactions.amountCents}) >= ${f.minAbsCents}` : undefined,
    f.maxAbsCents !== undefined ? sql`abs(${transactions.amountCents}) <= ${f.maxAbsCents}` : undefined,
    f.search
      ? or(like(transactions.displayName, `%${f.search}%`), like(transactions.descriptionRaw, `%${f.search}%`))
      : undefined,
  ].filter((c): c is NonNullable<typeof c> => c !== undefined);

  const base = db
    .select(ROW_COLUMNS)
    .from(transactions)
    .leftJoin(categories, eq(transactions.categoryId, categories.id))
    .leftJoin(commitments, eq(transactions.commitmentId, commitments.id))
    .leftJoin(accounts, eq(transactions.accountId, accounts.id))
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(transactions.bookingDate), desc(transactions.id));
  const rows = f.limit !== undefined ? await base.limit(f.limit) : await base;
  return rows.map(toRow);
}

// Shared query body for getTransaction/getTransactionByHash: only the where-clause differs.
async function selectDetail(db: Db, where: ReturnType<typeof eq>): Promise<TxDetailRaw | null> {
  const rows = await db
    .select({
      ...ROW_COLUMNS,
      valueDate: transactions.valueDate,
      counterpartyName: transactions.counterpartyName,
      counterpartyIban: transactions.counterpartyIban,
    })
    .from(transactions)
    .leftJoin(categories, eq(transactions.categoryId, categories.id))
    .leftJoin(commitments, eq(transactions.commitmentId, commitments.id))
    .leftJoin(accounts, eq(transactions.accountId, accounts.id))
    .where(where)
    .limit(1);
  const r = rows[0];
  if (!r) return null;
  return {
    ...toRow(r),
    valueDate: r.valueDate,
    counterpartyName: r.counterpartyName,
    counterpartyIban: r.counterpartyIban,
    accountName: (r.accountName as string) ?? '',
    accountRole: (r.accountRole as 'current' | 'savings') ?? 'current',
    accountIbanMasked: maskIban(r.accountIban as string | null),
  };
}

export async function getTransaction(db: Db, id: number): Promise<TxDetailRaw | null> {
  return selectDetail(db, eq(transactions.id, id));
}

// Demo routes reference a transaction by its dedupeHash rather than its numeric id (routes.json's
// tx-detail/tx-detail-commit/tx-detail-pending), since a hash is stable across a reseed and a raw
// autoincrement id isn't; app/(tabs)/transactions/[id].tsx and app/purchases/[id].tsx resolve a
// non-numeric route param through this.
export async function getTransactionByHash(db: Db, hash: string): Promise<TxDetailRaw | null> {
  return selectDetail(db, eq(transactions.dedupeHash, hash));
}

/** Every category, grouped by kind for CategoryPicker (Task 9) — the real taxonomy, not a curated subset. */
export interface CategoryRow { id: number; key: string; label: string; kind: string }
export async function listCategories(db: Db): Promise<CategoryRow[]> {
  // Category id order is the prototype's own order (7-js.html CATKEY); never rely on SQLite's scan order.
  const rows = await db.select({ id: categories.id, key: categories.key, label: categories.name, kind: categories.kind }).from(categories).orderBy(asc(categories.id));
  return rows;
}

/** Count of other transactions sharing this merchant (CategoryPicker's "apply to N earlier transactions"). */
export async function countByMerchant(db: Db, merchantKey: string, excludeId: number): Promise<number> {
  const rows = await db.select({ id: transactions.id }).from(transactions).where(eq(transactions.merchantKey, merchantKey));
  return rows.filter((r) => r.id !== excludeId).length;
}

/**
 * Every merchant's rule-suggested category, keyed by merchantKey — a "pending purchase" (manual source,
 * no categoryId/commitmentId yet, e.g. the demo's bol.com row) has no real category assigned, but its
 * merchant rule already names one (merchantRules seeds 'bol.com' -> Kleding); mapTxRow (useTransactions.ts)
 * uses this to show that suggested category for a pending row specifically, never for a plain needsReview
 * row (which intentionally shows no category chip, only "?").
 */
export interface MerchantCategory { merchantKey: string; key: string; label: string }
export async function listMerchantSuggestedCategories(db: Db): Promise<MerchantCategory[]> {
  return db
    .select({ merchantKey: merchantRules.merchantKey, key: categories.key, label: categories.name })
    .from(merchantRules)
    .innerJoin(categories, eq(merchantRules.categoryId, categories.id));
}

/**
 * Stores follow-up (stores spec §2.1): a row no rule and no AI could file is put under Overig with the "?" marker
 * and no category source. That pair — Overig without a source — marks it as filed by default: still open for a
 * model or a rule that arrives later. Every other filing records its source (setCategory).
 */
export const filedByDefault = sql`(${transactions.categorySource} IS NULL AND ${transactions.categoryId} = (SELECT id FROM categories WHERE key = 'overig'))`;

export async function fileByDefault(db: Db, ids: number[]): Promise<void> {
  if (!ids.length) return;
  const [overig] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'overig'));
  if (!overig) return;
  await db.update(transactions).set({ categoryId: overig.id, categorySource: null, promptVersion: null, needsReview: 1 }).where(and(inArray(transactions.id, ids), isNull(transactions.categoryId)));
}

// Phase 1 categorisation: rows without a category (or filed under Overig by default), never own transfers
// (`transfer:own` goes straight to the transfer category and never to the LLM). `ids` narrows to one import's rows.
export async function listUncategorised(db: Db, ids?: number[]): Promise<{ id: number; merchantKey: string; descriptionRaw: string; amountCents: number }[]> {
  if (ids && !ids.length) return [];
  return db
    .select({ id: transactions.id, merchantKey: transactions.merchantKey, descriptionRaw: transactions.descriptionRaw, amountCents: transactions.amountCents })
    .from(transactions)
    .where(and(or(isNull(transactions.categoryId), filedByDefault), notLike(transactions.merchantKey, 'transfer:%'), ids ? inArray(transactions.id, ids) : undefined))
    .orderBy(asc(transactions.id));
}

// Sets a row's category with where it came from; `promptVersion` is recorded for LLM results only.
export async function setCategory(db: Db, txId: number, categoryId: number, source: 'manual' | 'rule' | 'llm' | 'commitment', promptVersion?: string): Promise<void> {
  await db.update(transactions).set({ categoryId, categorySource: source, promptVersion: promptVersion ?? null }).where(eq(transactions.id, txId));
}

// The "?" chip: set by categorisation when the owner should look (low or middling confidence), cleared when
// the owner opens a categorised row's detail.
export async function setNeedsReview(db: Db, ids: number[], on: boolean): Promise<void> {
  if (!ids.length) return;
  await db.update(transactions).set({ needsReview: on ? 1 : 0 }).where(inArray(transactions.id, ids));
}
export async function clearReview(db: Db, id: number): Promise<void> {
  await db.update(transactions).set({ needsReview: 0 }).where(and(eq(transactions.id, id), sql`${transactions.categoryId} IS NOT NULL`));
}

// When the first transaction came in (Today's backup banner counts its 7 days from here); null before any.
export async function firstImportedAt(db: Db): Promise<string | null> {
  const [row] = await db.select({ at: sql<string | null>`min(${transactions.createdAt})` }).from(transactions);
  return row?.at ?? null;
}

// Rows an earlier run could not finish, for the next import to retry: no category, not an own transfer, and
// either never normalised (merchant_key '') or not already waiting on the owner's review — a row the model
// or the owner flagged is not re-sent to the LLM on every import.
export async function listUnfinished(db: Db): Promise<number[]> {
  const rows = await db
    .select({ id: transactions.id })
    .from(transactions)
    .where(and(isNull(transactions.categoryId), notLike(transactions.merchantKey, 'transfer:%'), or(eq(transactions.merchantKey, ''), eq(transactions.needsReview, 0))));
  return rows.map((r) => r.id);
}

// Every transaction in the shape the recurring detector reads (src/engine/recurring.ts TxLite). Own
// transfers are left out: moving money between one's own accounts is not a fixed cost or an income.
export async function listTransactionsLite(db: Db): Promise<{ merchantKey: string; displayName: string; bookingDate: string; amountCents: number; categoryId: number | null }[]> {
  const rows = await db
    .select({ merchantKey: transactions.merchantKey, displayName: transactions.displayName, bookingDate: transactions.bookingDate, amountCents: transactions.amountCents, categoryId: transactions.categoryId })
    .from(transactions)
    .where(notLike(transactions.merchantKey, 'transfer:%'));
  return rows.map((r) => ({ ...r, displayName: r.displayName ?? r.merchantKey }));
}

/** Debits booked within ±`days` of `date` (receipt matching, §9.1), latest first. */
export async function listDebitsAround(db: Db, date: string, days: number): Promise<MatchCandidate[]> {
  return db
    .select({ id: transactions.id, bookingDate: transactions.bookingDate, amountCents: transactions.amountCents, merchantKey: transactions.merchantKey, displayName: transactions.displayName, receiptId: transactions.receiptId })
    .from(transactions)
    .where(and(gte(transactions.bookingDate, addDays(date, -days)), lte(transactions.bookingDate, addDays(date, days)), lt(transactions.amountCents, 0)))
    .orderBy(desc(transactions.bookingDate), desc(transactions.id));
}
