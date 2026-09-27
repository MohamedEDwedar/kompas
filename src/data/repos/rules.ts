import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import type { Db } from '../db';
import { categories, corrections, merchantRules, transactions } from '../schema';
import { getClock } from '@/lib/clock';
import { updateLiabilitiesFromInstalments } from './liabilities';

// Merchant rules: one category per merchant key (phone spec §10.2). Seed and LLM rules never replace a rule
// the owner set by hand; a manual rule replaces anything.

export async function getRules(db: Db, keys: string[]): Promise<Map<string, { categoryId: number; subcategoryId: number | null; displayName: string; source: string }>> {
  if (!keys.length) return new Map();
  const rows = await db.select().from(merchantRules).where(inArray(merchantRules.merchantKey, keys));
  return new Map(rows.map((r) => [r.merchantKey, { categoryId: r.categoryId, subcategoryId: r.subcategoryId, displayName: r.displayName, source: r.source }]));
}

export async function upsertRule(db: Db, r: { merchantKey: string; displayName: string; categoryId: number; confidence: number; source: 'seed' | 'llm' | 'manual'; promptVersion?: string }): Promise<void> {
  const now = getClock()().toISOString();
  const [existing] = await db.select({ id: merchantRules.id, source: merchantRules.source }).from(merchantRules).where(eq(merchantRules.merchantKey, r.merchantKey));
  if (existing) {
    if (existing.source === 'manual' && r.source !== 'manual') return;
    await db.update(merchantRules).set({ displayName: r.displayName, categoryId: r.categoryId, confidence: r.confidence, source: r.source, promptVersion: r.promptVersion ?? null, updatedAt: now }).where(eq(merchantRules.id, existing.id));
    return;
  }
  await db.insert(merchantRules).values({ merchantKey: r.merchantKey, displayName: r.displayName, categoryId: r.categoryId, confidence: r.confidence, source: r.source, promptVersion: r.promptVersion ?? null, createdAt: now, updatedAt: now });
}

// Re-applies a merchant's rule to its rows. Rows categorised by hand or matched to a commitment keep their
// category; only uncategorised, rule and LLM rows follow the rule. Returns how many rows changed.
export async function applyRuleToRows(db: Db, merchantKey: string, categoryId: number, _opts: { overwriteManual: false }): Promise<number> {
  const res = await db
    .update(transactions)
    .set({ categoryId, categorySource: 'rule', promptVersion: null })
    .where(and(eq(transactions.merchantKey, merchantKey), or(isNull(transactions.categorySource), eq(transactions.categorySource, 'rule'), eq(transactions.categorySource, 'llm'))))
    .returning({ id: transactions.id });
  return res.length;
}

// Build spec §27.6: every correction of an LLM output is kept for the next prompt's eval set.
export async function recordCorrection(db: Db, c: { task: string; input: string; wrongOutput: string; rightOutput: string }): Promise<void> {
  await db.insert(corrections).values({ ...c, createdAt: getClock()().toISOString() });
}

// The owner changes a row's category (CategoryPicker): the row becomes `manual`, the merchant's rule becomes
// a manual rule no later seed or LLM answer replaces, and with applyToEarlier the merchant's other rule/LLM
// rows follow (hand-set and commitment rows keep theirs). Correcting an LLM answer is kept as eval data.
export async function changeCategory(db: Db, i: { txId: number; categoryId: number; applyToEarlier: boolean }): Promise<{ applied: number }> {
  const [tx] = await db.select().from(transactions).where(eq(transactions.id, i.txId));
  if (!tx) return { applied: 0 };
  const cats = await db.select({ id: categories.id, key: categories.key }).from(categories);
  const keyOf = (id: number | null) => cats.find((c) => c.id === id)?.key ?? null;
  await db.update(transactions).set({ categoryId: i.categoryId, categorySource: 'manual', promptVersion: null }).where(eq(transactions.id, i.txId));
  await upsertRule(db, { merchantKey: tx.merchantKey, displayName: tx.displayName ?? tx.merchantKey, categoryId: i.categoryId, confidence: 1, source: 'manual' });
  if (tx.categorySource === 'llm' && tx.categoryId !== i.categoryId) { // confirming an answer is not a correction
    await recordCorrection(db, { task: 'categorise', input: JSON.stringify({ merchantKey: tx.merchantKey, descriptionRaw: tx.descriptionRaw, promptVersion: tx.promptVersion }), wrongOutput: keyOf(tx.categoryId) ?? '', rightOutput: keyOf(i.categoryId) ?? '' });
  }
  const applied = i.applyToEarlier ? await applyRuleToRows(db, tx.merchantKey, i.categoryId, { overwriteManual: false }) : 0;
  // Task 4b: choosing Openstaand confirms a pay-later merchant (Jev's check band waits for this): its debits in
  // Openstaand stop asking and feed the liability now, with the balance question for a new one.
  if (keyOf(i.categoryId) === 'openstaand') {
    const ids = (await db.select({ id: transactions.id }).from(transactions).where(and(eq(transactions.merchantKey, tx.merchantKey), eq(transactions.categoryId, i.categoryId)))).map((r) => r.id);
    await db.update(transactions).set({ needsReview: 0 }).where(inArray(transactions.id, ids));
    await updateLiabilitiesFromInstalments(db, ids, getClock()());
  }
  return { applied };
}
