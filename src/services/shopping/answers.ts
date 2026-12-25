import type { Db } from '@/data/db';
import { forgetVerdict, OWNER_VERDICT, saveVerdicts, verdictOf } from '@/data/repos/shopping';
import type { Quote } from '@/engine/priceTypes';
import { pairOf } from './equivalence';
import { refreshStanding } from './listBest';

/**
 * "This is it" or "Not this" (S-52): the owner says whether a product a shop sells is the one on the list. Kept beside the classifier's verdicts, for
 * the product and not for the list, so it holds in every later check; no check asks about it again, changes it or prunes it. It goes with the shopping
 * lists ("Reset plan"), not with the shops. What the last checks came to is worked out again. `wanted`: the product's name, or the words on the list.
 * What it returns takes the answer back: what was there before is there again.
 */
export async function answerProduct(db: Db, wanted: string, quote: Quote, yes: boolean, now: Date): Promise<() => Promise<void>> {
  const pair = pairOf(wanted, quote);
  const before = await verdictOf(db, pair);
  await saveVerdicts(db, [{ ...pair, verdict: yes ? 'use' : 'drop', yes: null, promptVersion: OWNER_VERDICT, judgedAt: now.toISOString() }]);
  await refreshStanding(db, now);
  return async () => {
    await forgetVerdict(db, pair);
    if (before) await saveVerdicts(db, [before]);
    await refreshStanding(db, now);
  };
}

/** "Change" on an answered product (S-63): the answer goes, and the product is a question again, for the owner and for the next check. */
export async function withdrawAnswer(db: Db, wanted: string, quote: Quote, now: Date): Promise<void> {
  await forgetVerdict(db, pairOf(wanted, quote));
  await refreshStanding(db, now);
}
