import { and, desc, eq, gte, like, lte, or } from 'drizzle-orm';
import type { Db } from '../db';
import { accounts, categories, commitments, transactions } from '../schema';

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
  commitmentLabel: commitments.label,
  receiptId: transactions.receiptId,
  needsReview: transactions.needsReview,
  externalRef: transactions.externalRef,
  source: transactions.source,
  accountId: transactions.accountId,
  incomeSourceId: transactions.incomeSourceId,
  accountName: accounts.name,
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
    externalRef: (r.externalRef as string | null) ?? null,
    source: r.source as TxRowRaw['source'],
    accountId: r.accountId as number,
    accountShort: accountName.split(' ')[0] ?? '',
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
    limit?: number;
  } = {},
): Promise<TxRowRaw[]> {
  const where = [
    f.cycleStart ? gte(transactions.bookingDate, f.cycleStart) : undefined,
    f.cycleEnd ? lte(transactions.bookingDate, f.cycleEnd) : undefined,
    f.needsReview !== undefined ? eq(transactions.needsReview, f.needsReview ? 1 : 0) : undefined,
    f.categoryId !== undefined ? eq(transactions.categoryId, f.categoryId) : undefined,
    f.accountId !== undefined ? eq(transactions.accountId, f.accountId) : undefined,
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

export async function getTransaction(db: Db, id: number): Promise<TxDetailRaw | null> {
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
    .where(eq(transactions.id, id))
    .limit(1);
  const r = rows[0];
  if (!r) return null;
  const iban = r.accountIban as string | null;
  return {
    ...toRow(r),
    valueDate: r.valueDate,
    counterpartyName: r.counterpartyName,
    counterpartyIban: r.counterpartyIban,
    accountName: (r.accountName as string) ?? '',
    accountIbanMasked: iban && iban.length >= 4 ? `${iban.slice(0, 2)}•• •••• ${iban.slice(-4)}` : '',
  };
}
