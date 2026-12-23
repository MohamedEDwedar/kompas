import type { Db } from '@/data/db';
import { acknowledgePastAllowances, closeOpenPriceRises, insertAlerts, seenAmong } from '@/data/repos/alerts';
import { log } from '@/lib/log';
import { runRules } from './rules';
import type { AlertContext } from './types';

/**
 * Phase 6a Task 4: runs every rule and stores each new draft once. A dedupe key seen before (open or
 * acknowledged) is skipped — the key carries the subject and its date or cycle, so the same subject in a later
 * period raises a new alert. Past days' allowance rows are acknowledged: they belong to their morning.
 */
export async function evaluate(db: Db, ctx: AlertContext): Promise<{ inserted: number }> {
  const all = runRules(ctx);
  // Performance A: only the drafts' own keys are looked up (alerts_dedupe_key_idx), not every key ever stored.
  const seen = await seenAmong(db, [...new Set(all.flatMap((d) => [d.dedupeKey, ...(d.supersededBy ?? [])]))]);
  const drafts = all.filter((d) => !seen.has(d.dedupeKey) && !d.supersededBy?.some((k) => seen.has(k)));
  const unique = drafts.filter((d, i) => drafts.findIndex((x) => x.dedupeKey === d.dedupeKey) === i);
  await insertAlerts(db, unique, ctx.now);
  for (const d of unique) if (d.kind === 'commitment_price_rise') await closeOpenPriceRises(db, Number(d.payload.commitmentId), ctx.now, d.dedupeKey);
  await acknowledgePastAllowances(db, ctx.today, ctx.now);
  if (unique.length) log.info('alerts.evaluate', { inserted: unique.length });
  return { inserted: unique.length };
}
