import { and, asc, desc, eq, gte, inArray, isNull, like, lt, lte, notLike, or, sql, type SQL } from 'drizzle-orm';
import type { Db } from '../db';
import { accounts, categories, commitments, merchantRules, transactions } from '../schema';
import { addDays } from '@/lib/dateMath';
import type { MatchCandidate } from '@/match/receipt';
import { maskIban, shortName } from './accounts';
import { parseAmount } from '@/lib/parseAmount';
import type { Lang } from '@/state/session';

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
  source: string; // 'camt', 'manual' or a bank aggregator's id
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

// ---- Performance A: the Transactions list, one page at a time -------------------------------------------------

/** Rows per page: a screenful many times over, small enough that a page reads and maps in a few ms. */
export const TX_PAGE = 150;
/** The stretch of history one search page looks through (see listTransactionsPage). */
export const SEARCH_WINDOW_DAYS = 365;
/** Keyset cursor: the last row of the previous page, in the list's own order (booking_date DESC, id DESC). */
export interface TxCursor { date: string; id: number }
/** `from`/`to`: inclusive ISO days (Transactions' Period chip); `categoryId`: the Category chip. */
export interface TxListFilter { accountId?: number; needsReview?: boolean; search?: string; lang?: Lang; from?: string; to?: string; categoryId?: number }
export interface TxPage { rows: TxRowRaw[]; next: TxCursor | null }

const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * The search box ("shop or description"): the shown name or the raw bank text, case-insensitive (SQLite's LIKE folds
 * ASCII), plus the amount when the query reads as one — "12,50" finds € 12,50 either way round, "12" every amount
 * from € 12,00 to € 12,99. Written against the list query's alias `t`.
 */
export function txSearchWhere(query: string, lang: Lang = 'en'): SQL | undefined {
  const q = query.trim();
  if (!q) return undefined;
  const pattern = `%${likeEscape(q.toLowerCase())}%`;
  const text = sql`(coalesce(t.display_name, t.description_raw) like ${pattern} escape '\\' or t.description_raw like ${pattern} escape '\\')`;
  if (!/^[\s€+\-−]*[\d٠-٩۰-۹][\d٠-٩۰-۹.,٫٬\s]*$/.test(q)) return text;
  const cents = parseAmount(q, lang);
  if (cents == null) return text;
  const whole = !/[.,٫]\d{1,2}\s*$/.test(q);
  const abs = Math.abs(cents);
  return whole ? sql`(${text} or abs(t.amount_cents) between ${abs} and ${abs + 99})` : sql`(${text} or abs(t.amount_cents) = ${abs})`;
}

// The list's columns, positional (TX_COLS order), read with db.values(): the page query is raw SQL because drizzle's
// select builder and its joined-row mapping cost ~5 ms a page here, ten times the query itself.
const TX_COLS = sql`t.id, t.booking_date, t.amount_cents, coalesce(t.display_name, t.description_raw), t.description_raw, t.merchant_key, t.category_id,
  c.key, c.name, c.kind, t.commitment_id, case when m.confirmed = 1 then m.label end, t.receipt_id, t.needs_review, t.refunded_at, t.external_ref,
  t.source, t.account_id, a.name, t.income_source_id`;
const TX_FROM = sql`from transactions t left join categories c on c.id = t.category_id left join commitments m on m.id = t.commitment_id left join accounts a on a.id = t.account_id`;
type TxValues = [number, string, number, string, string, string, number | null, string | null, string | null, string | null, number | null, string | null, number | null, number, string | null, string | null, TxRowRaw['source'], number, string | null, number | null];
const fromValues = (v: TxValues): TxRowRaw => ({
  id: v[0], bookingDate: v[1], amountCents: v[2], displayName: v[3], descriptionRaw: v[4], merchantKey: v[5], categoryId: v[6],
  categoryKey: v[7], categoryLabel: v[8], categoryKind: v[9], commitmentId: v[10], commitmentLabel: v[11], receiptId: v[12], needsReview: !!v[13],
  refunded: v[14] != null, externalRef: v[15], source: v[16], accountId: v[17], accountShort: shortName(v[18] ?? ''), incomeSourceId: v[19],
});

function listWhere(f: TxListFilter): SQL[] {
  return [
    f.accountId !== undefined ? sql`t.account_id = ${f.accountId}` : undefined,
    f.categoryId !== undefined ? sql`t.category_id = ${f.categoryId}` : undefined,
    f.from ? sql`t.booking_date >= ${f.from}` : undefined,
    f.to ? sql`t.booking_date <= ${f.to}` : undefined,
    // A literal, so the partial index transactions_needs_review_idx applies.
    f.needsReview ? sql`t.needs_review = 1` : undefined,
    f.search ? txSearchWhere(f.search, f.lang) : undefined,
  ].filter((c): c is SQL => c !== undefined);
}
const whereOf = (parts: SQL[]) => (parts.length ? sql`where ${sql.join(parts, sql` and `)}` : sql``);
async function pageRows(db: Db, parts: SQL[], limit?: number): Promise<TxRowRaw[]> {
  const rows = await db.values<TxValues>(sql`select ${TX_COLS} ${TX_FROM} ${whereOf(parts)} order by t.booking_date desc, t.id desc${limit != null ? sql` limit ${limit}` : sql``}`);
  return (rows as unknown as TxValues[]).map(fromValues);
}

/**
 * One page of the list, newest first: `limit` rows after `cursor`, plus the rest of the last row's day, so a day
 * never splits across two pages (its header's subtotal is always whole). `next` is null on the last page.
 */
export async function listTransactionsPage(db: Db, f: TxListFilter, cursor: TxCursor | null, limit = TX_PAGE): Promise<TxPage> {
  const where = listWhere(f);
  const after = cursor ? [sql`(t.booking_date, t.id) < (${cursor.date}, ${cursor.id})`] : [];
  // A search reads its matches through the whole history, which no index narrows: one page looks at one window of
  // SEARCH_WINDOW_DAYS at most, so a page costs the same whether the term is common or matches nothing, and the next
  // page goes on with the window before it (the hook keeps asking while the list is short).
  let floor: string | null = null;
  if (f.search) {
    const top = cursor?.date ?? (await db.values<[string | null]>(sql`select max(booking_date) from transactions`))[0]?.[0];
    if (!top) return { rows: [], next: null };
    floor = addDays(top, -SEARCH_WINDOW_DAYS);
  }
  const rows = await pageRows(db, [...where, ...after, ...(floor ? [sql`t.booking_date >= ${floor}`] : [])], limit);
  if (rows.length < limit) {
    if (!floor || (f.from && floor <= f.from)) return { rows, next: null }; // the period starts inside this window
    const [older] = await db.values<[number]>(sql`select exists(select 1 from transactions where booking_date < ${floor})`);
    return { rows, next: older?.[0] ? { date: floor, id: 0 } : null };
  }
  const last = rows[rows.length - 1];
  const rest = await pageRows(db, [...where, sql`t.booking_date = ${last.bookingDate}`, sql`t.id < ${last.id}`]);
  const all = rest.length ? [...rows, ...rest] : rows;
  const end = all[all.length - 1];
  return { rows: all, next: { date: end.bookingDate, id: end.id } };
}

/** Rows with the "?" flag (the partial index transactions_needs_review_idx). */
export async function countNeedsReview(db: Db): Promise<number> {
  const [r] = await db.values<[number]>(sql`select count(*) from transactions where needs_review = 1`);
  return Number(r?.[0] ?? 0);
}

/** The newest `limit` rows (Today's two), in the list's shape — the raw page query without the page logic. */
export async function listRecentTransactions(db: Db, limit: number): Promise<TxRowRaw[]> {
  return pageRows(db, [], limit);
}

/** The list's header facts in one statement: whether there is any row at all, and how many are still to check. */
// `any` is the whole history's (a filter that matches nothing is not an empty phone); the review count follows the account.
export async function transactionSummary(db: Db, f: { accountId?: number } = {}): Promise<{ any: boolean; reviewCount: number }> {
  const acct = f.accountId !== undefined ? sql` and account_id = ${f.accountId}` : sql``;
  const [row] = await db.values<[number, number]>(sql`select exists(select 1 from transactions), (select count(*) from transactions where needs_review = 1${acct})`);
  return { any: !!row?.[0], reviewCount: Number(row?.[1] ?? 0) };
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
    .where(notLike(transactions.merchantKey, 'transfer:%'))
    // Insertion order, as the detector's proposals have always come: without it SQLite may read the rows through
    // transactions_store_totals_idx (it covers these columns) in merchant-key order.
    .orderBy(transactions.id);
  return rows.map((r) => ({ ...r, displayName: r.displayName ?? r.merchantKey }));
}

/**
 * Performance A: the detector's rows after a sync — the whole history of the merchants that have new rows, and of every
 * merchant an income source (confirmed or proposed) was found at (the main income is the largest monthly one of them
 * all), by the merchant-key index. Not every transaction, on every sync.
 */
export async function listTransactionsLiteFor(db: Db, ids: number[]): Promise<{ merchantKey: string; displayName: string; bookingDate: string; amountCents: number; categoryId: number | null }[]> {
  if (!ids.length) return [];
  const keys = new Set<string>();
  for (let i = 0; i < ids.length; i += 500) {
    for (const [k] of (await db.values<[string]>(sql`select distinct merchant_key from transactions where id in (${sql.join(ids.slice(i, i + 500).map((id) => sql`${id}`), sql`, `)})`)) as unknown as [string][]) keys.add(k);
  }
  if (![...keys].some((k) => !k.startsWith('transfer:'))) return [];
  for (const [k] of (await db.values<[string | null]>(sql`select merchant_key from income_sources where merchant_key is not null`)) as unknown as [string | null][]) if (k) keys.add(k);
  const list = [...keys].filter((k) => !k.startsWith('transfer:'));
  const out: { merchantKey: string; displayName: string; bookingDate: string; amountCents: number; categoryId: number | null }[] = [];
  for (let i = 0; i < list.length; i += 500) {
    const rows = (await db.values<[string, string, string, number, number | null]>(sql`select merchant_key, coalesce(display_name, merchant_key), booking_date, amount_cents, category_id from transactions
      where merchant_key in (${sql.join(list.slice(i, i + 500).map((k) => sql`${k}`), sql`, `)})`)) as unknown as [string, string, string, number, number | null][];
    for (const [merchantKey, displayName, bookingDate, amountCents, categoryId] of rows) out.push({ merchantKey, displayName, bookingDate, amountCents, categoryId });
  }
  return out;
}

/**
 * Bank credits booked within ±`days` of `date` that nothing has claimed yet: no receipt, commitment or income source, no
 * purchase and no settle-up points at them (settling a debt between members, Task 4). Nearest first, then the lower id.
 */
export async function listCreditsAround(db: Db, date: string, days: number): Promise<{ id: number; bookingDate: string; amountCents: number; categoryId: number | null; categorySource: string | null }[]> {
  const rows = (await db.values<[number, string, number, number | null, string | null]>(sql`select t.id, t.booking_date, t.amount_cents, t.category_id, t.category_source
    from transactions t
    where t.booking_date >= ${addDays(date, -days)} and t.booking_date <= ${addDays(date, days)} and t.amount_cents > 0
      and t.receipt_id is null and t.commitment_id is null and t.income_source_id is null
      and not exists (select 1 from purchases p where p.transaction_id = t.id)
      and not exists (select 1 from share_settlements s where s.transaction_id = t.id)
    order by abs(julianday(t.booking_date) - julianday(${date})), t.id`)) as unknown as [number, string, number, number | null, string | null][];
  return rows.map(([id, bookingDate, amountCents, categoryId, categorySource]) => ({ id, bookingDate, amountCents, categoryId, categorySource }));
}

/** Debits booked within ±`days` of `date` (receipt matching, §9.1), latest first. */
export async function listDebitsAround(db: Db, date: string, days: number): Promise<MatchCandidate[]> {
  return db
    .select({ id: transactions.id, bookingDate: transactions.bookingDate, amountCents: transactions.amountCents, merchantKey: transactions.merchantKey, displayName: transactions.displayName, receiptId: transactions.receiptId })
    .from(transactions)
    .where(and(gte(transactions.bookingDate, addDays(date, -days)), lte(transactions.bookingDate, addDays(date, days)), lt(transactions.amountCents, 0)))
    .orderBy(desc(transactions.bookingDate), desc(transactions.id));
}
