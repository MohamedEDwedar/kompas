import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { and, desc, eq, inArray, isNotNull, ne, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { categories, liabilityPurchases, merchantRules, purchases, receipts, transactions } from '@/data/schema';
import { aliasesOf, resolveStore } from '@/data/repos/stores';
import { getSetting } from '@/data/repos/settings';
import { storeKeyForName } from '@/normalise/merchant';
import { isExcludedKey } from './identity';
import { buildLedgers } from './purchases';
import { excludedSettingKey } from './queries';

// Winkels (stores spec §3.1): a transaction's, receipt's or purchase's store name opens its store. This finds the
// store a merchant key belongs to (one alias hop) and says whether it is one, by the same rules the list uses
// (identity.ts isExcludedKey, spec §2.2, and Jev's payee-type verdict), in a few indexed lookups instead of the whole
// catalog: cash, own money, income, bills and people are not stores, so their names do not link.

type Cat = { key: string; kind: string };

/** The store key a merchant key opens, or null when it is not a store. `hasDocs`: the row has a receipt or an order. */
export async function storeOfKey(db: Db, merchantKey: string, hasDocs = false): Promise<string | null> {
  if (!merchantKey) return null;
  const store = await resolveStore(db, merchantKey);
  const members = [store, ...(await aliasesOf(db, store)).map((a) => a.aliasKey)];
  const category = await categoryOf(db, store, members);
  if (isExcludedKey(store, category, true)) return null;
  const verdict = await getSetting<boolean>(db, excludedSettingKey(store));
  if (verdict === true) return null;
  // An `iban:` transfer filed under Overig is a person's unless the store has a card payment, a receipt or an order.
  const isStore = verdict === false || !store.startsWith('iban:') || (category && category.key !== CATEGORY_KEY.other) || hasDocs || (await hasCardOrDocs(db, members));
  // A category comes from a rule or a bank row, and either gives the store its page.
  return isStore && (category || (await hasPage(db, store, members))) ? store : null;
}

/** Whether a store without a category has a page (queries.ts storeDetail): a bank row, or a document that counts. An order refunded before the bank showed it is in no store. */
async function hasPage(db: Db, store: string, members: string[]): Promise<boolean> {
  const [row] = await db.select({ id: transactions.id }).from(transactions).where(inArray(transactions.merchantKey, members)).limit(1);
  return !!row || (await buildLedgers(db, store)).has(store);
}

/** storeOfKey for a document's printed shop name (a receipt, a pay-later purchase). */
export function storeOfName(db: Db, name: string): Promise<string | null> {
  return name.trim() ? storeOfKey(db, storeKeyForName(name), true) : Promise.resolve(null);
}

// The store's own rule's category, else a member key's, else its latest row's (as the list's identity).
async function categoryOf(db: Db, store: string, members: string[]): Promise<Cat | null> {
  const rules = await db.select({ key: merchantRules.merchantKey, cat: categories.key, kind: categories.kind }).from(merchantRules)
    .innerJoin(categories, eq(categories.id, merchantRules.categoryId)).where(inArray(merchantRules.merchantKey, members));
  const rule = rules.find((r) => r.key === store) ?? rules[0];
  if (rule) return { key: rule.cat, kind: rule.kind };
  const [latest] = await db.select({ cat: categories.key, kind: categories.kind }).from(transactions)
    .innerJoin(categories, eq(categories.id, transactions.categoryId)).where(inArray(transactions.merchantKey, members))
    .orderBy(desc(transactions.bookingDate)).limit(1);
  return latest ? { key: latest.cat, kind: latest.kind } : null;
}

async function hasCardOrDocs(db: Db, members: string[]): Promise<boolean> {
  const named = members.filter((k) => k.startsWith('name:'));
  const [card] = named.length ? await db.select({ id: transactions.id }).from(transactions)
    .where(and(inArray(transactions.merchantKey, named), ne(transactions.source, 'manual'), sql`${transactions.amountCents} < 0`)).limit(1) : [];
  if (card) return true;
  const rows = sql`(SELECT id FROM transactions WHERE merchant_key IN (${sql.join(members.map((k) => sql`${k}`), sql`, `)}))`;
  for (const t of [receipts, purchases, liabilityPurchases]) {
    const [hit] = await db.select({ id: t.id }).from(t).where(and(isNotNull(t.transactionId), sql`${t.transactionId} IN ${rows}`)).limit(1);
    if (hit) return true;
  }
  return false;
}
