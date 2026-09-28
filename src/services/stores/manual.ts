import { eq, inArray } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { merchantRules, transactions } from '@/data/schema';
import { applyRuleToRows, upsertRule } from '@/data/repos/rules';
import { aliasesOf, resolveStore } from '@/data/repos/stores';

// Winkels (stores spec §3.2 actions, §3.3 sheets): the owner's own choices for a whole store. Each is written as
// `manual` — a manual rule, a manual alias, a manual "not the same" — so no later sync, link or AI answer
// (Jev's best name and label, a match at any confidence) ever overwrites it.

/** The store's keys: its own and every key joined to it. */
async function membersOf(db: Db, store: string): Promise<string[]> {
  return [store, ...(await aliasesOf(db, store)).map((a) => a.aliasKey)];
}

/** The store's name as it shows now: its own rule's, a member's rule's, else its latest row's, else its key. */
async function currentName(db: Db, store: string, members: string[]): Promise<string> {
  const rules = await db.select({ key: merchantRules.merchantKey, name: merchantRules.displayName }).from(merchantRules).where(inArray(merchantRules.merchantKey, members));
  const rule = rules.find((r) => r.key === store) ?? rules[0];
  if (rule) return rule.name;
  const [row] = await db.select({ name: transactions.displayName }).from(transactions).where(inArray(transactions.merchantKey, members)).limit(1);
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
