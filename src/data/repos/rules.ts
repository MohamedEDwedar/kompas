import { and, eq, inArray, isNotNull, isNull, or } from 'drizzle-orm';
import type { Db } from '../db';
import { categoryIdByKey } from './categories';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { alerts, categories, corrections, merchantRules, transactions } from '../schema';
import { getClock } from '@/lib/clock';
import { removeNonOutstandingPayments, updateLiabilitiesFromInstalments } from './liabilities';
import { closePayLaterQuestion } from './payLater';
import { followCategories } from './split';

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
  // A row without a merchant key (a Shops reset, a failed lookup) is only itself: no rule for '' and no sweep of every other keyless row.
  const keyed = tx.merchantKey !== '';
  if (keyed) await upsertRule(db, { merchantKey: tx.merchantKey, displayName: tx.displayName ?? tx.merchantKey, categoryId: i.categoryId, confidence: 1, source: 'manual' });
  if (tx.categorySource === 'llm' && tx.categoryId !== i.categoryId) { // confirming an answer is not a correction
    await recordCorrection(db, { task: 'categorise', input: JSON.stringify({ merchantKey: tx.merchantKey, descriptionRaw: tx.descriptionRaw, promptVersion: tx.promptVersion }), wrongOutput: keyOf(tx.categoryId) ?? '', rightOutput: keyOf(i.categoryId) ?? '' });
  }
  const applied = i.applyToEarlier && keyed ? await applyRuleToRows(db, tx.merchantKey, i.categoryId, { overwriteManual: false }) : 0;
  // Task 4b: choosing Openstaand confirms a pay-later merchant (Jev's check band waits for this): its debits in
  // Openstaand stop asking and feed the liability now (a new one has an unknown balance).
  if (keyOf(i.categoryId) === CATEGORY_KEY.outstanding) {
    const ids = keyed ? (await db.select({ id: transactions.id }).from(transactions).where(and(eq(transactions.merchantKey, tx.merchantKey), eq(transactions.categoryId, i.categoryId)))).map((r) => r.id) : [tx.id];
    await db.update(transactions).set({ needsReview: 0 }).where(inArray(transactions.id, ids));
    await updateLiabilitiesFromInstalments(db, ids, getClock()());
    // Task 8b: that answers the merchant's pay-later question, if one is open.
    if (keyed) await closePayLaterQuestion(db, tx.merchantKey, 'yes', getClock()());
  }
  // Out of Openstaand: the debit is no pay-later instalment. Its payment goes (an empty provider with it) and the merchant's answer is remembered as No,
  // so a later guess never files it there again (recategorising it away removes it, decision 7).
  if (keyOf(tx.categoryId) === CATEGORY_KEY.outstanding && keyOf(i.categoryId) !== CATEGORY_KEY.outstanding) {
    await removeNonOutstandingPayments(db, getClock()());
    if (keyed) await closePayLaterQuestion(db, tx.merchantKey, 'no', getClock()());
  }
  await followCategories(db, getClock()()); // a shared payment: the household gets its new category (R-2)
  return { applied };
}

/**
 * Task 8b: the owner answers the Inbox's pay-later question (src/data/repos/payLater.ts), by its alert id.
 * Yes: the merchant's rule becomes a manual Openstaand rule named for the provider; its rule, AI and uncategorised
 * rows follow (hand-set rows keep theirs) under that name, stop asking, and feed the liability (a new one asks for
 * its balance, as always). No: the rows keep their category and the categorised ones stop asking. The answer is
 * kept either way, so the key is never asked again. An answered question, or another kind's id, does nothing.
 */
export async function answerPayLater(db: Db, alertId: number, yes: boolean, now: Date): Promise<void> {
  const [q] = await db.select().from(alerts).where(and(eq(alerts.id, alertId), eq(alerts.kind, 'paylater_question'), isNull(alerts.acknowledgedAt)));
  if (!q) return;
  const p = JSON.parse(q.payloadJson) as { merchantKey?: unknown; payee?: unknown; label?: unknown };
  if (typeof p.merchantKey !== 'string' || !p.merchantKey) return;
  const key = p.merchantKey;
  if (!yes) {
    await db.update(transactions).set({ needsReview: 0 }).where(and(eq(transactions.merchantKey, key), isNotNull(transactions.categoryId)));
    await closePayLaterQuestion(db, key, 'no', now);
    return;
  }
  const outstanding = await categoryIdByKey(db, CATEGORY_KEY.outstanding);
  if (outstanding == null) return;
  const label = [p.label, p.payee].find((v): v is string => typeof v === 'string' && v.trim() !== '') ?? key;
  await upsertRule(db, { merchantKey: key, displayName: label, categoryId: outstanding, confidence: 1, source: 'manual' });
  await applyRuleToRows(db, key, outstanding, { overwriteManual: false });
  const ids = (await db.select({ id: transactions.id }).from(transactions).where(and(eq(transactions.merchantKey, key), eq(transactions.categoryId, outstanding)))).map((r) => r.id);
  if (ids.length) {
    await db.update(transactions).set({ needsReview: 0 }).where(inArray(transactions.id, ids));
    await db.update(transactions).set({ displayName: label }).where(and(inArray(transactions.id, ids), isNull(transactions.commitmentId)));
  }
  await updateLiabilitiesFromInstalments(db, ids, now);
  await closePayLaterQuestion(db, key, 'yes', now);
}
