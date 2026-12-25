import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { eq, inArray, like } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { receipts, transactions } from '@/data/schema';
import { resolveStore, setAlias } from '@/data/repos/stores';
import { isIntermediary } from '@/normalise/intermediary';
import { isBusinessName, isCardPayment, isDirectDebit, storeKeyForName } from '@/normalise/merchant';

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

// The payment-request service alone names nobody: what is asked about such a payment may say so.
const REQUEST_SERVICE = /^name:(?:AAB INZ )?TIKKIE$/;

/**
 * Privacy: the payees known by name only (`name:`) whose name may be a person's. This is the one place that decides, for everything that is sent. A company's is only
 * what the bank shows to be one: a payment to it by card, or one that it collected (isCardPayment, isDirectDebit). Whatever else there is under that name, a transfer,
 * a row without a label or a debt the owner typed, is a person's; maySendName then lets a company's name through. A name from a receipt or an order is not a payee's:
 * it is not in here. `keys`: only those; one without any row is a person's too.
 */
export async function personNamedKeys(db: Db, keys?: string[]): Promise<Set<string>> {
  const asked = keys?.filter((k) => k.startsWith('name:'));
  if (asked && !asked.length) return new Set();
  const rows = await db.select({ key: transactions.merchantKey, description: transactions.descriptionRaw, source: transactions.source, hash: transactions.dedupeHash }).from(transactions)
    .where(asked ? inArray(transactions.merchantKey, asked) : like(transactions.merchantKey, 'name:%'));
  const payees = new Set<string>();
  const companies = new Set<string>();
  const documents = new Set<string>(); // the spend row of an order (bookReceiptSpend)
  for (const r of rows) {
    if (r.source === 'manual') (r.hash.startsWith('receipt:') ? documents : payees).add(r.key);
    else (isCardPayment(r.description) || isDirectDebit(r.description) ? companies : payees).add(r.key);
  }
  for (const k of asked ?? []) if (!documents.has(k)) payees.add(k);
  return new Set([...payees].filter((k) => !companies.has(k) && !REQUEST_SERVICE.test(k)));
}

/**
 * Whether a key's name may leave the phone (to Jev or the owner's model): that of an `iban:` key, or of a `name:` key that may be a person's (`people`:
 * personNamedKeys), only when it is surely a business's (isBusinessName); any other one always.
 */
export function maySendName(key: string, name: string, people: ReadonlySet<string>): boolean {
  return !(key.startsWith('iban:') || people.has(key)) || isBusinessName(name);
}

/** linkAlias for a receipt the owner linked to a bank row by hand (LinkReceipt): the keys are read from both rows. */
export async function linkReceiptAlias(db: Db, receiptId: number, transactionId: number, now: Date): Promise<void> {
  const [r] = await db.select({ merchant: receipts.merchant }).from(receipts).where(eq(receipts.id, receiptId));
  const [t] = await db.select({ key: transactions.merchantKey }).from(transactions).where(eq(transactions.id, transactionId));
  if (r?.merchant.trim() && t) await linkAlias(db, storeKeyForName(r.merchant), t.key, now);
}
