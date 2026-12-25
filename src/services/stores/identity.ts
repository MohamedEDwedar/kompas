import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { and, eq, inArray, like, ne } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { receipts, transactions } from '@/data/schema';
import { resolveStore, setAlias } from '@/data/repos/stores';
import { isIntermediary } from '@/normalise/intermediary';
import { isBusinessName, isDirectDebit, isTransferNamed, storeKeyForName } from '@/normalise/merchant';

// Winkels (stores spec §2.1–§2.2): which merchant keys are stores, and the alias a link writes. Rules only — no
// brand list; the ambiguous cases are for Jev's payee-type question (storeAi.ts).

// Money that is not buying from a shop or service: pay, savings, own money moved, ignored rows.
const NOT_SPEND_KINDS = new Set(['income', 'savings', 'transfer', 'ignore']);
// Housing, taxes and loan repayments are bills, not stores.
const NOT_STORE_CATEGORIES = new Set<string>([CATEGORY_KEY.housing, CATEGORY_KEY.taxes, CATEGORY_KEY.loan]);
// A payment request to a person, named by the bank's own words.
const PAYMENT_REQUEST = /^name:(TIKKIE|BETAALVERZOEK)\b/;

/**
 * Spec §2.2: a key is not a store when it is cash or an own transfer; its category is income, savings, a transfer
 * or ignored, or housing, taxes or a loan; it is a payment request; or it is an `iban:` key (a transfer) with no
 * card payment, receipt or purchase that is filed under Overig or not filed at all (uncategorised rows show as
 * Overig) — a transfer to a person. `hasCardOrDocs` is true when the store has a card payment, a receipt or a
 * purchase.
 */
export function isExcludedKey(key: string, category: { key: string; kind: string } | null, hasCardOrDocs: boolean): boolean {
  if (key === 'atm' || key === 'transfer:own') return true;
  if (category && (NOT_SPEND_KINDS.has(category.kind) || NOT_STORE_CATEGORIES.has(category.key))) return true;
  if (PAYMENT_REQUEST.test(key)) return true;
  return key.startsWith('iban:') && !hasCardOrDocs && (category == null || category.key === CATEGORY_KEY.other);
}

/**
 * A receipt or purchase (`docKey`) was linked to a bank row (`txKey`): the document's key joins the bank row's
 * store with source `link`, unless the keys already share a store, a manual alias or a manual "not the same"
 * blocks it (setAlias), or the bank key names a payment service (a shop is never merged into Mollie; the mail
 * matcher gives such a row the shop's own key instead).
 */
export async function linkAlias(db: Db, docKey: string, txKey: string, now: Date): Promise<void> {
  if (!docKey || !txKey || docKey === txKey) return;
  if (txKey.startsWith('name:') && isIntermediary(txKey.slice(5), '')) return;
  const store = await resolveStore(db, txKey);
  if (store === docKey || (await resolveStore(db, docKey)) === store) return;
  await setAlias(db, docKey, store, 'link', null, now);
}

/**
 * Privacy (stores follow-up 2): the `name:` keys whose every bank row is named by a SEPA transfer's or direct
 * debit's "Naam:" line (no card payment). Such a name may be a private person's, like an `iban:` counterparty.
 * `keys` limits the look to those keys.
 */
export async function transferNamedKeys(db: Db, keys?: string[]): Promise<Set<string>> {
  const rows = await db.select({ key: transactions.merchantKey, description: transactions.descriptionRaw }).from(transactions)
    .where(and(keys ? inArray(transactions.merchantKey, keys.filter((k) => k.startsWith('name:'))) : like(transactions.merchantKey, 'name:%'), ne(transactions.source, 'manual')));
  const card = new Set<string>();
  const transfer = new Set<string>();
  for (const r of rows) (isTransferNamed(r.description) ? transfer : card).add(r.key);
  return new Set([...transfer].filter((k) => !card.has(k)));
}

// The payment-request service alone names nobody: what is asked about such a payment may say so.
const REQUEST_SERVICE = /^name:(?:AAB INZ )?TIKKIE$/;

/**
 * Of a payee known by name only (`name:`): the keys whose name may be a person's, for what is asked about recurring payments, wishes and invoices (K-2). A person
 * cannot collect a direct debit and has no card terminal, so one such row makes it a company's; without one it is a transfer's or a payment request's.
 * categorise and the shops go by transferNamedKeys, which withholds the names of direct debits too.
 */
export function personNamedKeys(rows: readonly { merchantKey: string; descriptionRaw: string }[]): Set<string> {
  const company = new Set(rows.filter((r) => !isTransferNamed(r.descriptionRaw) || isDirectDebit(r.descriptionRaw)).map((r) => r.merchantKey));
  return new Set(rows.flatMap((r) => (r.merchantKey.startsWith('name:') && !company.has(r.merchantKey) && !REQUEST_SERVICE.test(r.merchantKey) ? [r.merchantKey] : [])));
}

/**
 * Whether a key's name may leave the phone (to Jev or the owner's model): always for a card, receipt or order
 * name; for an `iban:` key or a transfer-named `name:` key only when it is surely a business's (isBusinessName).
 */
export function maySendName(key: string, name: string, transferNamed: ReadonlySet<string>): boolean {
  return !(key.startsWith('iban:') || transferNamed.has(key)) || isBusinessName(name);
}

/** linkAlias for a receipt the owner linked to a bank row by hand (LinkReceipt): the keys are read from both rows. */
export async function linkReceiptAlias(db: Db, receiptId: number, transactionId: number, now: Date): Promise<void> {
  const [r] = await db.select({ merchant: receipts.merchant }).from(receipts).where(eq(receipts.id, receiptId));
  const [t] = await db.select({ key: transactions.merchantKey }).from(transactions).where(eq(transactions.id, transactionId));
  if (r?.merchant.trim() && t) await linkAlias(db, storeKeyForName(r.merchant), t.key, now);
}
