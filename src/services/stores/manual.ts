import { and, desc, eq, inArray, isNotNull } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { categories, merchantRules, transactions } from '@/data/schema';
import { categoryIdByKey } from '@/data/repos/categories';
import { CATEGORY_KEY } from '@/data/seed/categoryKeys';
import { applyRuleToRows, upsertRule } from '@/data/repos/rules';
import { aliasesOf, decidePair, removeAlias, resolveStore, setAlias } from '@/data/repos/stores';

// Winkels (stores spec §3.2 actions, §3.3 sheets): the owner's own choices for a whole store. Each is written as
// `manual` — a manual rule, a manual alias, a manual "not the same" — so no later sync, link or AI answer
// (Jev's best name and label, a match at any confidence) ever overwrites it.

/** The store's keys: its own and every key joined to it. */
async function membersOf(db: Db, store: string): Promise<string[]> {
  return [store, ...(await aliasesOf(db, store)).map((a) => a.aliasKey)];
}

/** The store's name as it shows now: its own rule's, a member's rule's, else its latest row's, else its key. */
export async function currentName(db: Db, store: string, members: string[]): Promise<string> {
  const rules = await db.select({ key: merchantRules.merchantKey, name: merchantRules.displayName }).from(merchantRules).where(inArray(merchantRules.merchantKey, members));
  const rule = rules.find((r) => r.key === store) ?? rules[0];
  if (rule) return rule.name;
  const [row] = await db.select({ name: transactions.displayName }).from(transactions).where(inArray(transactions.merchantKey, members)).orderBy(desc(transactions.bookingDate), desc(transactions.id)).limit(1);
  return row?.name?.trim() || store.replace(/^(name|iban):/, '');
}

/**
 * Categorie wijzigen for a whole store: the store's rule becomes the owner's (manual) with the category, and the rows
 * of every key of the store that a rule or the AI filed follow it (hand-set rows keep theirs). Returns how many rows
 * changed.
 */
export async function setStoreCategory(db: Db, key: string, categoryId: number): Promise<number> {
  const store = await resolveStore(db, key);
  const members = await membersOf(db, store);
  const [own] = await db.select({ name: merchantRules.displayName }).from(merchantRules).where(eq(merchantRules.merchantKey, store));
  await upsertRule(db, { merchantKey: store, displayName: own?.name ?? (await currentName(db, store, members)), categoryId, confidence: 1, source: 'manual' });
  let applied = 0;
  for (const k of members) applied += await applyRuleToRows(db, k, categoryId, { overwriteManual: false });
  return applied;
}

export const STORE_NAME_MAX = 40;

/**
 * Naam wijzigen (`sh-store-rename`): the store's name becomes the owner's (merchant_rules.display_name, source
 * manual), trimmed, 1–40 characters. A store without a rule yet keeps the category it shows.
 */
export async function renameStore(db: Db, key: string, name: string, _now: Date): Promise<void> {
  const clean = name.replace(/\s+/g, ' ').trim();
  if (!clean || clean.length > STORE_NAME_MAX) throw new Error(`renameStore: a name of 1–${STORE_NAME_MAX} characters`);
  const store = await resolveStore(db, key);
  const members = await membersOf(db, store);
  const categoryId = await categoryIdOf(db, store, members);
  await upsertRule(db, { merchantKey: store, displayName: clean, categoryId, confidence: 1, source: 'manual' });
}

// The category the store shows: its own rule's, a member's rule's, else its latest row's, else Overig.
async function categoryIdOf(db: Db, store: string, members: string[]): Promise<number> {
  const rules = await db.select({ key: merchantRules.merchantKey, categoryId: merchantRules.categoryId }).from(merchantRules).where(inArray(merchantRules.merchantKey, members));
  const rule = rules.find((r) => r.key === store) ?? rules[0];
  if (rule) return rule.categoryId;
  const [row] = await db.select({ categoryId: transactions.categoryId }).from(transactions)
    .where(and(inArray(transactions.merchantKey, members), isNotNull(transactions.categoryId))).orderBy(desc(transactions.bookingDate)).limit(1);
  if (row?.categoryId != null) return row.categoryId;
  const other = await categoryIdByKey(db, CATEGORY_KEY.other);
  if (other == null) throw new Error('category overig is not seeded');
  return other;
}

/**
 * Samenvoegen met… (`sh-store-merge`): every key of the store `from` belongs to joins the store of `into` as the
 * owner's (manual aliases), and the two are the same for good (a manual pair). Refused (false) when both are one
 * store already, a merge into itself included.
 */
export async function mergeStores(db: Db, from: string, into: string, now: Date): Promise<boolean> {
  const source = await resolveStore(db, from);
  const target = await resolveStore(db, into);
  if (source === target) return false;
  for (const k of await membersOf(db, source)) await setAlias(db, k, target, 'manual', null, now);
  await decidePair(db, source, target, true, 'manual', now);
  return true;
}

/**
 * Namen splitsen (`sh-store-split`): each chosen key of the store is its own store again, and not the same as the
 * store for good (a manual pair), so no link or AI match joins them back. The store's own key is never split off.
 * Returns how many keys were split off.
 */
export async function splitKeys(db: Db, storeKey: string, keys: string[], now: Date): Promise<number> {
  const store = await resolveStore(db, storeKey);
  const joined = new Set((await aliasesOf(db, store)).map((a) => a.aliasKey));
  let n = 0;
  for (const k of new Set(keys)) {
    if (k === store || !joined.has(k)) continue;
    await removeAlias(db, k);
    await decidePair(db, k, store, false, 'manual', now);
    n++;
  }
  return n;
}
