import type { Db } from '@/data/db';
import { listTransactionsLite } from '@/data/repos/transactions';
import { getRules } from '@/data/repos/rules';
import { listConfirmedKeys, listDismissedKeys, upsertCandidates, withdrawCandidates } from '@/data/repos/planWrite';
import { detectRecurring } from '@/engine/recurring';
import { applyRecurringKinds, candidateId, classifyRecurring } from '@/services/recurring/classifyRecurring';

// After new rows land: run the detector over every transaction and write what it finds to the confirm
// queue. A merchant rule (seed, LLM or the owner's own) decides the proposed category; dismissed merchants
// stay dismissed; confirmed rows only learn their newest date. H1 (Jev everywhere): with a TypeSafe key, Jev
// says what kind each open candidate is (classifyRecurring) and the answers are applied before the write.
export async function detectRecurringCandidates(db: Db, now: Date, opts: { fetchImpl?: typeof fetch } = {}): Promise<{ inserted: number; updated: number }> {
  const cs = detectRecurring(await listTransactionsLite(db), now);
  const rules = await getRules(db, [...new Set(cs.map((c) => c.merchantKey))]);
  for (const c of cs) {
    const rule = rules.get(c.merchantKey);
    if (rule) {
      c.suggestedCategoryId = rule.categoryId;
      c.displayName = rule.displayName;
    }
  }
  const dismissed = await listDismissedKeys(db);
  // Only candidates the owner has not decided on are asked about.
  const confirmed = await listConfirmedKeys(db);
  const open = cs.filter((c) => !dismissed.has(candidateId(c)) && !confirmed.has(candidateId(c)));
  const { keep, withdrawn } = applyRecurringKinds(cs, await classifyRecurring(db, open, opts));
  await withdrawCandidates(db, withdrawn);
  return upsertCandidates(db, keep, dismissed);
}
