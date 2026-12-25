import type { Db } from '@/data/db';
import { listTransactionsLite, listTransactionsLiteFor } from '@/data/repos/transactions';
import { getRules } from '@/data/repos/rules';
import { listConfirmedKeys, listDismissedKeys, upsertCandidates, withdrawCandidates } from '@/data/repos/planWrite';
import { detectRecurring } from '@/engine/recurring';
import { applyRecurringKinds, candidateId, classifyRecurring } from '@/services/recurring/classifyRecurring';
import { personPayeeKeys } from '@/services/stores/queries';

// After new rows land: run the detector over every transaction and record what it finds in the plan (auto-record: no
// confirm step). A merchant rule (seed, LLM or the owner's own) decides the category; merchants the owner deleted
// stay deleted; recorded rows only learn the detector's facts. H1 (Jev everywhere): with a TypeSafe key, Jev
// says what kind each open candidate is (classifyRecurring) and the answers are applied before the write.
// Performance A: after a sync (`newIds`), only the merchants with new rows are looked at again — with the merchants of
// the income sources, since the main-income role is the largest monthly income of them all — each over its whole
// history (a yearly cost needs three years to be seen three times). A merchant without new rows would come out as it
// did at its last new row. Without `newIds` (a full rescan), every transaction.
export async function detectRecurringCandidates(db: Db, now: Date, newIds?: number[], opts: { fetchImpl?: typeof fetch } = {}): Promise<{ inserted: number; updated: number }> {
  let rows;
  if (newIds) {
    rows = await listTransactionsLiteFor(db, newIds);
    if (!rows.length) return { inserted: 0, updated: 0 };
  } else rows = await listTransactionsLite(db);
  const cs = detectRecurring(rows, now);
  const rules = await getRules(db, [...new Set(cs.map((c) => c.merchantKey))]);
  for (const c of cs) {
    const rule = rules.get(c.merchantKey);
    if (rule) {
      c.suggestedCategoryId = rule.categoryId;
      c.displayName = rule.displayName;
    }
  }
  const dismissed = await listDismissedKeys(db);
  // Only candidates that are not recorded or deleted yet are asked about.
  const confirmed = await listConfirmedKeys(db);
  const open = cs.filter((c) => !dismissed.has(candidateId(c)) && !confirmed.has(candidateId(c)));
  const applied = applyRecurringKinds(cs, await classifyRecurring(db, open, opts));
  // M2 (Jev everywhere): payments to a payee Winkels' classifier answer says is a private person (act) are not a fixed
  // cost; the stored answer is read, nothing is asked. Income from a person stays.
  const persons = await personPayeeKeys(db);
  const toPerson = (c: (typeof cs)[number]) => c.kind === 'commitment' && !c.toJoint && persons.has(c.merchantKey); // a joint account has a person's name too
  await withdrawCandidates(db, [...applied.withdrawn, ...applied.keep.filter(toPerson)]);
  return upsertCandidates(db, applied.keep.filter((c) => !toPerson(c)), dismissed);
}
