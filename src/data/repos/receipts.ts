import { and, asc, count, desc, eq, gte, isNull, like, lt, lte, ne, sql, type SQL } from 'drizzle-orm';
import { allDescriptors, descriptorOf, isSourceId } from '@/integrations/receipts/descriptors';
import type { Db } from '../db';
import { atomic } from '../atomic';
import { accounts, liabilities, liabilityPurchases, products, receiptItems, receipts, transactions } from '../schema';
import { getClock } from '@/lib/clock';
import { amsterdamDay } from '@/lib/dates';
import { addDays } from '@/lib/dateMath';
import { checkKindOf, parseCheckNote, sumNote, type CheckNote } from '@/match/receiptValidate';
import { paidItemCents } from './paid';
import { likeEscape } from './transactions';
import { SHARED_TX, type Scope } from '@/sharing/scope';
import { nameNorm } from '@/normalise/item';
import { storeKeyForName } from '@/normalise/merchant';
import { getSetting, setSetting } from './settings';
import { recordLocalChange } from '@/sharing/record';
import { recordVariant } from './stores';
import { afterLiabilityChange } from './liabilityLedger';

export interface ReceiptDetail {
  id: number;
  merchant: string;
  store: string | null;
  purchasedAt: string;
  totalCents: number;
  items: { id: number; name: string; qty: number; kind: string | null; priceCents: number; discountCents: number; discount: boolean; needsReview: boolean; productId: number | null; subcategoryId: number | null; canonicalName: string | null; nameEn: string | null; nameAr: string | null }[];
  transactionId: number | null;
  source: string;
  /** Typed in by hand: a photo source with no printed total (insertManualReceipt). */
  manual: boolean;
  /** The quiet note (the lines and the total differ), or null. */
  note: CheckNote | null;
  imagePath: string | null;
  /** An order mail's order number, how it was paid, the day a refund struck it, and its pay-later plan (null when paid at once). */
  orderId: string | null;
  paymentMethod: string | null;
  refundedAt: string | null;
  payLater: PayLaterPlan | null;
}

export interface PayLaterPlan { provider: string; amountCents: number; parts: number; perPartCents: number; nextDue: string | null }

export async function getReceipt(db: Db, id: number, today: string = amsterdamDay(getClock()())): Promise<ReceiptDetail | null> {
  const rows = await db.select({ id: receipts.id, orderId: receipts.orderId, paymentMethod: receipts.paymentMethod, refundedAt: receipts.refundedAt, merchant: receipts.merchant, store: receipts.store, purchasedAt: receipts.purchasedAt, totalCents: receipts.totalCents, transactionId: receipts.transactionId, checkNote: receipts.checkNote, source: receipts.source, rawJson: receipts.rawJson, imagePath: receipts.imagePath })
    .from(receipts).where(eq(receipts.id, id)).limit(1);
  const r = rows[0];
  if (!r) return null;
  const items = await db
    .select({ item: receiptItems, nameEn: products.nameEn, nameAr: products.nameAr })
    .from(receiptItems)
    .leftJoin(products, eq(products.id, receiptItems.productId))
    .where(eq(receiptItems.receiptId, id))
    .orderBy(asc(receiptItems.id));
  const [lp] = await db.select({ p: liabilityPurchases, provider: liabilities.provider }).from(liabilityPurchases).innerJoin(liabilities, eq(liabilities.id, liabilityPurchases.liabilityId)).where(eq(liabilityPurchases.receiptId, id)).limit(1);
  const due = lp ? ((lp.p.scheduleJson ? (JSON.parse(lp.p.scheduleJson) as { due: string }[]) : []).map((i) => i.due).find((d) => d >= today) ?? lp.p.firstDue) : null;
  const payLater = lp ? { provider: lp.provider, amountCents: lp.p.amountCents, parts: lp.p.instalments, perPartCents: Math.round(lp.p.amountCents / lp.p.instalments), nextDue: due } : null;
  return {
    id: r.id,
    orderId: r.orderId, paymentMethod: r.paymentMethod, refundedAt: r.refundedAt, payLater,
    merchant: r.merchant,
    store: r.store,
    purchasedAt: r.purchasedAt,
    totalCents: r.totalCents,
    transactionId: r.transactionId,
    note: parseCheckNote(r.checkNote),
    source: r.source,
    manual: r.source === 'photo' && r.rawJson == null,
    imagePath: r.imagePath,
    items: items.map(({ item: i, nameEn, nameAr }) => ({
      nameEn, nameAr,
      id: i.id,
      name: i.name,
      qty: i.qty,
      kind: i.itemKind,
      priceCents: i.lineTotalCents,
      discountCents: i.discountCents,
      discount: i.lineTotalCents < 0,
      needsReview: i.needsReview === 1,
      productId: i.productId,
      subcategoryId: i.subcategoryId,
      canonicalName: i.canonicalName,
    })),
  };
}

export interface UnlinkedReceipt { id: number; merchant: string; source: string; manual: boolean; purchasedAt: string; totalCents: number; itemCount: number }

/** Receipts with no matching transaction yet (LinkReceipt sheet, Task 9). */
export async function listUnlinkedReceipts(db: Db, range?: { from?: string; to?: string }): Promise<UnlinkedReceipt[]> {
  // The day window is in SQL: purchased_at is 'YYYY-MM-DD' with an optional time, so the day bounds compare as text.
  const where = and(isNull(receipts.transactionId), isNull(receipts.refundedAt), sql`${receipts.id} not in (select receipt_id from liability_purchases where receipt_id is not null)`, range?.from ? gte(receipts.purchasedAt, range.from) : undefined, range?.to ? lt(receipts.purchasedAt, addDays(range.to, 1)) : undefined);
  const rows = await db.select({ id: receipts.id, merchant: receipts.merchant, source: receipts.source, rawJson: receipts.rawJson, purchasedAt: receipts.purchasedAt, totalCents: receipts.totalCents })
    .from(receipts).where(where).orderBy(desc(receipts.purchasedAt));
  const counts = new Map((await db.select({ id: receiptItems.receiptId, n: count() }).from(receiptItems)
    .innerJoin(receipts, eq(receipts.id, receiptItems.receiptId)).where(where).groupBy(receiptItems.receiptId)).map((c) => [c.id, c.n]));
  return rows.map(({ rawJson, ...r }) => ({ ...r, manual: r.source === 'photo' && rawJson == null, itemCount: counts.get(r.id) ?? 0 }));
}

/** Receipts of one source purchased on or after `since` (ISO date) — Settings → Bonnen's photo count. */
export async function countReceiptsSince(db: Db, source: string, since: string): Promise<number> {
  const [row] = await db.select({ n: count() }).from(receipts).where(and(eq(receipts.source, source), gte(receipts.purchasedAt, since)));
  return row?.n ?? 0;
}

/** Link a receipt and a bank debit both ways (§9.1). One transaction: a crash between the
 *  two writes leaves neither side linked, never a claimed debit. */
export async function linkReceipt(db: Db, receiptId: number, transactionId: number, confidence: number): Promise<void> {
  await atomic(db, async () => {
    await db.update(receipts).set({ transactionId, matchConfidence: confidence }).where(eq(receipts.id, receiptId));
    await db.update(transactions).set({ receiptId }).where(eq(transactions.id, transactionId));
  });
}

export interface NewReceipt { source: string; externalId?: string | null; merchant: string; store: string | null; purchasedAt: string; totalCents: number; imagePath: string | null; rawJson: string | null; rawSource?: string | null; checkNote?: CheckNote | null; orderId?: string | null; messageRef?: string | null; paymentMethod?: string | null }
export interface NewReceiptItem { name: string; qty: number; unitPriceCents: number | null; lineTotalCents: number; discountCents: number; needsReview?: boolean }

/** Phase 7: a store receipt already stored (UNIQUE(source, external_id)). */
export async function receiptExists(db: Db, source: NewReceipt['source'], externalId: string): Promise<boolean> {
  const [r] = await db.select({ id: receipts.id }).from(receipts).where(and(eq(receipts.source, source), eq(receipts.externalId, externalId)));
  return !!r;
}

/** The id of a stored store receipt that has no lines (the app died between the receipt row and its lines), else null. */
export async function lineslessReceiptId(db: Db, source: NewReceipt['source'], externalId: string): Promise<number | null> {
  const [r] = await db.select({ id: receipts.id }).from(receipts).where(and(eq(receipts.source, source), eq(receipts.externalId, externalId), sql`not exists (select 1 from receipt_items where receipt_id = ${receipts.id})`));
  return r?.id ?? null;
}

/** A scanned or imported receipt with its lines; returns the receipt id and the item ids in line order. */
export async function insertReceipt(db: Db, r: NewReceipt, items: NewReceiptItem[]): Promise<{ id: number; itemIds: number[] }> {
  if (!isSourceId(r.source)) throw new Error(`unknown receipt source "${r.source}"`);
  const [row] = await db.insert(receipts).values({ ...r, checkNote: r.checkNote ? JSON.stringify(r.checkNote) : null, status: 'confirmed', createdAt: getClock()().toISOString() }).returning({ id: receipts.id });
  await recordReceiptVariant(db, r.merchant, r.source, r.purchasedAt);
  const itemIds: number[] = [];
  for (const i of items) {
    const [it] = await db.insert(receiptItems).values({ receiptId: row.id, name: i.name, nameNorm: nameNorm(i.name), qty: i.qty, unitPriceCents: i.unitPriceCents, lineTotalCents: i.lineTotalCents, discountCents: i.discountCents, needsReview: i.needsReview ? 1 : 0 }).returning({ id: receiptItems.id });
    itemIds.push(it.id);
  }
  return { id: row.id, itemIds };
}

export const mailExternalId = (merchantKey: string, orderId: string | null, totalCents: number, day: string) => `mail:${merchantKey}|${orderId ?? ''}|${totalCents}|${day}`;
export const dismissedReceiptKey = (externalId: string) => `receipt.dismissed.${externalId}`;

export interface NewMailReceipt { merchant: string; orderId: string | null; purchasedAt: string; totalCents: number; paymentMethod: string; messageRef: string; rawJson: string; items: { name: string; qty: number; lineTotalCents: number }[] }

/**
 * An order announced by e-mail is a normal receipt (decision 4): recorded at once, unlinked until its bank debit arrives (the
 * receipt matcher). Idempotent on its external id, and one order number at one shop is one receipt (the confirmation and the payment
 * mail differ in date and total). null: the owner deleted this receipt earlier, so it stays gone.
 */
export async function insertMailReceipt(db: Db, r: NewMailReceipt, now: Date): Promise<{ id: number; created: boolean } | null> {
  const key = storeKeyForName(r.merchant);
  const day = r.purchasedAt.slice(0, 10);
  const externalId = mailExternalId(key, r.orderId, r.totalCents, day);
  if (await getSetting<boolean>(db, dismissedReceiptKey(externalId))) return null;
  const [known] = await db.select({ id: receipts.id }).from(receipts).where(and(eq(receipts.source, 'mail'), eq(receipts.externalId, externalId)));
  if (known) return { id: known.id, created: false };
  if (r.orderId) {
    const same = (await db.select({ id: receipts.id, merchant: receipts.merchant }).from(receipts).where(and(eq(receipts.source, 'mail'), eq(receipts.orderId, r.orderId)))).find((x) => storeKeyForName(x.merchant) === key);
    if (same) return { id: same.id, created: false };
  }
  const { id } = await insertReceipt(db, {
    source: 'mail', externalId, merchant: r.merchant, store: null, purchasedAt: day, totalCents: r.totalCents, imagePath: null, rawJson: r.rawJson,
    orderId: r.orderId, messageRef: r.messageRef, paymentMethod: r.paymentMethod,
  }, r.items.map((i) => ({ name: i.name, qty: i.qty, unitPriceCents: null, lineTotalCents: i.lineTotalCents, discountCents: 0 })));
  await recordLocalChange(db, 'receipt', id, 'created', now); // after the lines; the adapter shares facts only, never ids or mail
  return { id, created: true };
}

export async function setReceiptPaymentMethod(db: Db, id: number, method: string): Promise<void> {
  await db.update(receipts).set({ paymentMethod: method }).where(eq(receipts.id, id));
}

/**
 * A pay-later order's spend. No bank row will carry the order total, so one manual transaction books it on the order day in its
 * category (never without one: a transaction with no category looks like a pending purchase), linked both ways to the receipt. It
 * is the spend record pay-later orders always had, not a placeholder for a debit. Null without an account. Idempotent.
 */
export async function bookReceiptSpend(db: Db, receiptId: number, categoryId: number | null, now: Date): Promise<number | null> {
  const [r] = await db.select().from(receipts).where(eq(receipts.id, receiptId));
  if (!r) return null;
  if (r.transactionId != null) return r.transactionId;
  const [account] = await db.select({ id: accounts.id }).from(accounts).limit(1);
  if (!account) return null;
  const day = r.purchasedAt.slice(0, 10);
  const [tx] = await db.insert(transactions).values({
    accountId: account.id, bookingDate: day, valueDate: day, amountCents: -r.totalCents, currency: 'EUR', descriptionRaw: `${r.merchant}${r.orderId ? ` · ${r.orderId}` : ''}`,
    merchantKey: storeKeyForName(r.merchant), displayName: r.merchant, categoryId, categorySource: 'manual', source: 'manual', externalRef: r.messageRef ? `mail:${r.messageRef}` : null,
    dedupeHash: `receipt:${receiptId}`, needsReview: 0, createdAt: now.toISOString(),
  }).returning({ id: transactions.id });
  await linkReceipt(db, receiptId, tx.id, 1);
  return tx.id;
}

/** Takes the spend row of a pay-later order away (a bank row is never touched): the receipt waits for its debit like any order. The caller wraps it in `atomic` (it is also called inside one). */
export async function removeReceiptSpend(db: Db, receiptId: number): Promise<void> {
  const [r] = await db.select({ txId: receipts.transactionId }).from(receipts).where(eq(receipts.id, receiptId));
  if (r?.txId == null) return;
  const [t] = await db.select({ h: transactions.dedupeHash }).from(transactions).where(eq(transactions.id, r.txId));
  if (t?.h !== `receipt:${receiptId}`) return;
  await db.update(receipts).set({ transactionId: null, matchConfidence: null }).where(eq(receipts.id, receiptId));
  await db.update(liabilityPurchases).set({ transactionId: null }).where(eq(liabilityPurchases.transactionId, r.txId));
  await db.delete(transactions).where(eq(transactions.id, r.txId));
}

/**
 * Shops repair: a store receipt's lines as its store sends them now (the receipt row, its bank link and match stay).
 * No table references receipt_items.id, so the old lines go without orphans. No transaction (the sync's drivers are
 * sync on the phone, async on web): the new lines go in first, then the old ones (lower ids) go, then the receipt row
 * changes. A run stopped between the steps leaves old and new lines together and the receipt never without lines;
 * repairStoreReceipts notes the receipt it is replacing, so the next run replaces it again.
 */
export async function replaceReceiptItems(db: Db, receiptId: number, patch: { totalCents: number; rawJson: string; rawSource: string | null; checkNote?: CheckNote | null; store?: string }, items: NewReceiptItem[]): Promise<void> {
  const [old] = await db.select({ top: sql<number | null>`max(${receiptItems.id})` }).from(receiptItems).where(eq(receiptItems.receiptId, receiptId));
  const rows = items.map((i) => ({ receiptId, name: i.name, nameNorm: nameNorm(i.name), qty: i.qty, unitPriceCents: i.unitPriceCents, lineTotalCents: i.lineTotalCents, discountCents: i.discountCents, needsReview: i.needsReview ? 1 : 0 }));
  // 7 bound values per row; SQLite allows 999 per statement.
  for (let n = 0; n < rows.length; n += 100) await db.insert(receiptItems).values(rows.slice(n, n + 100));
  if (old?.top != null) await db.delete(receiptItems).where(and(eq(receiptItems.receiptId, receiptId), lte(receiptItems.id, old.top)));
  const { checkNote, ...rest } = patch;
  await db.update(receipts).set({ ...rest, checkNote: checkNote ? JSON.stringify(checkNote) : null, status: 'confirmed' }).where(eq(receipts.id, receiptId));
}

/** The owner's edit of one line (Receipt detail → ItemEdit); `kindSource: 'manual'` marks the line as the owner's. */
export async function updateItem(db: Db, id: number, patch: { name: string; lineTotalCents: number }): Promise<void> {
  const [row] = await db.update(receiptItems).set({ ...patch, nameNorm: nameNorm(patch.name), kindSource: 'manual' }).where(eq(receiptItems.id, id)).returning({ receiptId: receiptItems.receiptId });
  if (row) { await syncManualTotal(db, row.receiptId); await refreshNote(db, row.receiptId); }
}

/** "+ Artikel toevoegen": an empty line the owner fills in. */
export async function addItem(db: Db, receiptId: number): Promise<number> {
  const [row] = await db.insert(receiptItems).values({ receiptId, name: '', lineTotalCents: 0 }).returning({ id: receiptItems.id });
  return row.id;
}

/** "Handmatig invoeren" after a failed read: an empty receipt that keeps the photo; the owner adds the lines. */
export async function insertManualReceipt(db: Db, imagePath: string | null, purchasedAt: string): Promise<number> {
  const { id } = await insertReceipt(db, { source: 'photo', merchant: '', store: null, purchasedAt, totalCents: 0, imagePath, rawJson: null }, []);
  return id;
}

// Sheet/ReceiptStore (§5.35): the store name and town; an empty name leaves the receipt unnamed ("Bon").
export async function setReceiptStore(db: Db, id: number, v: { merchant: string; store: string | null }): Promise<void> {
  const [before] = await db.select({ merchant: receipts.merchant, source: receipts.source, purchasedAt: receipts.purchasedAt }).from(receipts).where(eq(receipts.id, id));
  await db.update(receipts).set({ merchant: v.merchant.trim(), store: v.store?.trim() || null }).where(eq(receipts.id, id));
  if (before && before.merchant !== v.merchant.trim()) await recordReceiptVariant(db, v.merchant, before.source, before.purchasedAt);
}

// Winkels (stores spec §2.1): the store's spelling on a receipt, keyed like a bank row — a store app's receipt
// as `app`, a photographed one as `photo`. An unnamed receipt has none yet.
async function recordReceiptVariant(db: Db, merchant: string, source: NewReceipt['source'], purchasedAt: string): Promise<void> {
  if (!merchant.trim()) return;
  await recordVariant(db, storeKeyForName(merchant), merchant, source === 'photo' ? 'photo' : source === 'mail' ? 'mail' : 'app', purchasedAt.slice(0, 10));
}

// The quiet note follows the owner's edits: a receipt with a printed total whose lines now add up loses it, and one
// still off keeps the current difference. A date note is the date's, not the sum's: left alone.
async function refreshNote(db: Db, receiptId: number): Promise<void> {
  const [r] = await db.select({ rawJson: receipts.rawJson, total: receipts.totalCents, note: receipts.checkNote, source: receipts.source }).from(receipts).where(eq(receipts.id, receiptId));
  if (!r || r.rawJson == null) return;
  const old = parseCheckNote(r.note);
  const lines = await db.select({ line_total_cents: receiptItems.lineTotalCents, discount_cents: receiptItems.discountCents }).from(receiptItems).where(eq(receiptItems.receiptId, receiptId));
  const sum = sumNote(checkKindOf(r.source), { total_cents: r.total, items: lines });
  const next: CheckNote | null = sum ?? (old?.reason === 'date_invalid' ? old : null);
  await db.update(receipts).set({ checkNote: next ? JSON.stringify(next) : null }).where(eq(receipts.id, receiptId));
}

// A receipt typed in by hand has no printed total (raw_json is null): its total is the sum of its lines.
async function syncManualTotal(db: Db, receiptId: number): Promise<void> {
  const [r] = await db.select({ rawJson: receipts.rawJson, source: receipts.source }).from(receipts).where(eq(receipts.id, receiptId));
  if (!r || r.rawJson != null || r.source !== 'photo') return;
  const lines = await db.select({ c: receiptItems.lineTotalCents }).from(receiptItems).where(eq(receiptItems.receiptId, receiptId));
  await db.update(receipts).set({ totalCents: lines.reduce((a, l) => a + l.c, 0) }).where(eq(receipts.id, receiptId));
}

/** Other items (on any receipt) whose name normalises to the same key — a correction applies to them too. */
export async function countSameNameNorm(db: Db, itemId: number): Promise<number> {
  const [n] = await db.values<[number]>(sql`select count(*) from receipt_items where id <> ${itemId} and name_norm <> '' and name_norm = (select name_norm from receipt_items where id = ${itemId})`) as unknown as [number][];
  return n?.[0] ?? 0;
}

/** Removes the receipt and its lines and unlinks its transaction; the caller deletes the image file. */
export async function deleteReceipt(db: Db, id: number): Promise<{ imagePath: string | null }> {
  const [r] = await db.select({ imagePath: receipts.imagePath, source: receipts.source, externalId: receipts.externalId }).from(receipts).where(eq(receipts.id, id));
  if (!r) return { imagePath: null };
  // Before the row goes, so privacy is still readable; the receipt's share link stays as the delete's tombstone.
  if (r.source === 'mail') await recordLocalChange(db, 'receipt', id, 'deleted', new Date());
  await atomic(db, async () => {
    // A mail receipt that goes is remembered, so a re-read mail never brings it back (decision 2's rule for receipts).
    if (r.source === 'mail' && r.externalId) await setSetting(db, dismissedReceiptKey(r.externalId), true);
    // A pay-later order goes whole: its spend row (receipt:<id>) and its debt, then what is owed is worked out again. Not nested in another atomic.
    const debts = await db.select({ id: liabilityPurchases.id, liabilityId: liabilityPurchases.liabilityId }).from(liabilityPurchases).where(eq(liabilityPurchases.receiptId, id));
    await removeReceiptSpend(db, id);
    for (const d of debts) await db.delete(liabilityPurchases).where(eq(liabilityPurchases.id, d.id));
    await db.update(transactions).set({ receiptId: null }).where(eq(transactions.receiptId, id));
    await db.delete(receiptItems).where(eq(receiptItems.receiptId, id));
    await db.delete(receipts).where(eq(receipts.id, id));
    for (const l of new Set(debts.map((d) => d.liabilityId))) await afterLiabilityChange(db, l, getClock()());
  });
  return { imagePath: r.imagePath };
}

/** Unlinked receipts purchased within ±`days` of `date` (LinkReceipt from a transaction). */
export async function listUnlinkedAround(db: Db, date: string, days: number): Promise<UnlinkedReceipt[]> {
  return listUnlinkedReceipts(db, { from: addDays(date, -days), to: addDays(date, days) });
}

// Phase 8 (chat, §13.3): receipt lines in a date range, newest first, and the totals per item kind.
export type ItemKind = NonNullable<typeof receiptItems.$inferSelect.itemKind>;
const receiptDay = sql<string>`substr(${receipts.purchasedAt}, 1, 10)`;
export async function listReceiptItems(db: Db, f: { from: string; to: string; merchant?: string; kind?: ItemKind; limit: number }): Promise<{ date: string; merchant: string; name: string; kind: ItemKind; priceCents: number }[]> {
  const rows = await db
    .select({ date: receiptDay, merchant: receipts.merchant, name: receiptItems.name, kind: receiptItems.itemKind, priceCents: paidItemCents })
    .from(receiptItems)
    .innerJoin(receipts, eq(receipts.id, receiptItems.receiptId))
    .where(and(gte(receiptDay, f.from), lte(receiptDay, f.to), f.merchant ? like(receipts.merchant, `%${f.merchant}%`) : undefined, f.kind ? eq(receiptItems.itemKind, f.kind) : undefined))
    .orderBy(desc(receipts.purchasedAt), asc(receiptItems.id))
    .limit(f.limit);
  return rows.map((r) => ({ ...r, kind: r.kind ?? 'other' }));
}
// Grocery kinds per cycle: an order e-mail's lines carry no kind and are not groceries, so they stay out (their lines are still listed by listReceiptItems).
export async function itemKindTotals(db: Db, from: string, to: string): Promise<{ kind: ItemKind; totalCents: number }[]> {
  const rows = await db
    .select({ kind: receiptItems.itemKind, totalCents: sql<number>`sum(${paidItemCents})`.mapWith(Number) })
    .from(receiptItems)
    .innerJoin(receipts, eq(receipts.id, receiptItems.receiptId))
    .where(and(gte(receiptDay, from), lte(receiptDay, to), ne(receipts.source, 'mail')))
    .groupBy(receiptItems.itemKind);
  const byKind = new Map<ItemKind, number>();
  for (const r of rows) byKind.set(r.kind ?? 'other', (byKind.get(r.kind ?? 'other') ?? 0) + r.totalCents);
  return [...byKind].map(([kind, totalCents]) => ({ kind, totalCents })).sort((a, b) => b.totalCents - a.totalCents || a.kind.localeCompare(b.kind));
}

export interface ReceiptListRow { id: number; source: string; merchant: string; manual: boolean; purchasedAt: string; totalCents: number; linked: boolean; refunded: boolean; itemCount: number }
export interface ReceiptListFilter {
  /** Inclusive days. */
  period?: { from: string; to: string } | null;
  source?: 'email' | 'shop' | 'scan' | 'hand' | null;
  linked?: boolean | null;
  /** Shop name or an item name. */
  search?: string;
  scope?: Scope;
  limit: number;
  /** The last row of the previous page. */
  after?: { purchasedAt: string; id: number } | null;
}

/** The most rows one page holds (AGENTS.md §7). */
const RECEIPT_PAGE_MAX = 200;
/** As the Transactions search: LIKE folds ASCII case, and typed wildcards are literal. */
const likeText = (s: string) => `%${likeEscape(s.toLowerCase())}%`;

const fromKind = (kind: 'mail' | 'store') => {
  const ids = allDescriptors().filter((d) => d.kind === kind).map((d) => d.id);
  return ids.length ? sql`+r.source in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})` : sql`0`;
};

/**
 * The Receipts list (Money → Receipts): every stored receipt (a refunded one too, as in Shops), newest first, keyset-paged.
 * One statement, walked along receipts_purchased_at_idx: the unary + keeps the planner off the source and transaction
 * indexes, which would sort every match. Never selects the raw text of a receipt.
 */
export async function listReceiptsPage(db: Db, f: ReceiptListFilter): Promise<ReceiptListRow[]> {
  const cond: SQL[] = [sql`1`];
  // purchased_at is 'YYYY-MM-DD' with an optional time, so the day bounds compare as text.
  if (f.period) cond.push(sql`r.purchased_at >= ${f.period.from} and r.purchased_at < ${addDays(f.period.to, 1)}`);
  if (f.source === 'email') cond.push(fromKind('mail'));
  if (f.source === 'shop') cond.push(fromKind('store'));
  if (f.source === 'scan') cond.push(sql`+r.source = 'photo' and r.raw_json is not null`);
  if (f.source === 'hand') cond.push(sql`+r.source = 'photo' and r.raw_json is null`);
  if (f.linked != null) cond.push(f.linked ? sql`+r.transaction_id is not null` : sql`+r.transaction_id is null`);
  const search = f.search?.trim();
  if (search) {
    const p = likeText(search);
    cond.push(sql`(r.merchant like ${p} escape '\\' or exists (select 1 from receipt_items i where i.receipt_id = r.id and i.name like ${p} escape '\\'))`);
  }
  // A receipt is shared when its debit is; one with no debit is Mine.
  if (f.scope && f.scope !== 'all') {
    const shared = sql`exists (select 1 from transactions t where t.id = r.transaction_id and ${SHARED_TX})`;
    cond.push(f.scope === 'shared' ? shared : sql`not ${shared}`);
  }
  if (f.after) cond.push(sql`(r.purchased_at, r.id) < (${f.after.purchasedAt}, ${f.after.id})`);
  const rows = (await db.values<[number, string, string, number, string, number, number | null, number, number]>(sql`
    select r.id, r.source, r.merchant, r.source = 'photo' and r.raw_json is null, r.purchased_at, r.total_cents, r.transaction_id,
      (select count(*) from receipt_items i where i.receipt_id = r.id), r.refunded_at is not null
    from receipts r where ${sql.join(cond, sql` and `)}
    order by r.purchased_at desc, r.id desc limit ${Math.min(f.limit, RECEIPT_PAGE_MAX)}`)) as unknown as [number, string, string, number, string, number, number | null, number, number][];
  return rows.map(([id, source, merchant, manual, purchasedAt, totalCents, tx, n, refunded]) => ({ id, source, merchant, manual: !!manual, purchasedAt, totalCents, linked: tx != null, refunded: !!refunded, itemCount: Number(n) }));
}
