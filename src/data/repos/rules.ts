import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import type { Db } from '../db';
import { corrections, merchantRules, transactions } from '../schema';
import { getClock } from '@/lib/clock';

// Merchant rules: one category per merchant key (phone spec §10.2). Seed and LLM rules never replace a rule
// the owner set by hand; a manual rule replaces anything.

export async function getRules(db: Db, keys: string[]): Promise<Map<string, { categoryId: number; displayName: string; source: string }>> {
  if (!keys.length) return new Map();
  const rows = await db.select().from(merchantRules).where(inArray(merchantRules.merchantKey, keys));
  return new Map(rows.map((r) => [r.merchantKey, { categoryId: r.categoryId, displayName: r.displayName, source: r.source }]));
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
