import type { Db } from '@/data/db';
import { listTransactionsLite } from '@/data/repos/transactions';
import { getRules } from '@/data/repos/rules';
import { listDismissedKeys, upsertCandidates } from '@/data/repos/planWrite';
import { detectRecurring } from '@/engine/recurring';

// After new rows land: run the detector over every transaction and write what it finds to the confirm
// queue. A merchant rule (seed, LLM or the owner's own) decides the proposed category; dismissed merchants
// stay dismissed; confirmed rows only learn their newest date.
export async function detectRecurringCandidates(db: Db, now: Date): Promise<{ inserted: number; updated: number }> {
  const cs = detectRecurring(await listTransactionsLite(db), now);
  const rules = await getRules(db, [...new Set(cs.map((c) => c.merchantKey))]);
  for (const c of cs) {
    const rule = rules.get(c.merchantKey);
    if (rule) {
      c.suggestedCategoryId = rule.categoryId;
      c.displayName = rule.displayName;
    }
  }
  return upsertCandidates(db, cs, await listDismissedKeys(db));
}
