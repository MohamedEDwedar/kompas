import type { Db } from '@/data/db';
import { settledOnJoint } from '@/data/repos/settleRows';
import { countJointBills, endCostsOfJoint, endJointBills } from '@/data/repos/sharedCosts';
import { countJointPayments, endJointPayments } from '@/data/repos/split';
import { getHousehold } from './repo';
import { undoSettlement } from './settleUp';
import { withShareLock } from './sync';

// What was shared and settled up on a joint account before the owner marked it as one (C8, D-4). Nobody owed anything for it, but the balance says so on both phones, and it may
// have been paid since: so the owner is asked, once, and nothing is taken back by itself. No figure of this phone is corrected for it either way (data/repos/myShare.ts).

/** `payments`: shared payments and bills of shared costs that the account paid. `settled`: settle-ups that were money put on it, or that came from it. */
export interface BeforeJoint { payments: number; settled: number }

/** What there is to ask about. Reads only. */
export async function beforeJoint(db: Db, now: Date): Promise<BeforeJoint> {
  const h = await getHousehold(db);
  if (!h) return { payments: 0, settled: 0 };
  return { payments: (await countJointPayments(db)) + (await countJointBills(db, now)), settled: (await settledOnJoint(db, h.myMemberId)).length };
}

/** "Take them back": from today the others owe nothing for those payments, and what was settled by mistake is owed again. Only what this phone paid or received; the other phone asks its own owner. */
export async function takeBackBefore(db: Db, now: Date): Promise<BeforeJoint> {
  const h = await getHousehold(db);
  if (!h) return { payments: 0, settled: 0 };
  const payments = await withShareLock(async () => {
    await endCostsOfJoint(db, now); // first, so that a cost which runs is noted as taken over
    return (await endJointPayments(db, 'all', now)) + (await endJointBills(db, now));
  });
  let settled = 0;
  for (const shareId of await settledOnJoint(db, h.myMemberId)) if (await undoSettlement(db, shareId, now)) settled++;
  return { payments, settled };
}

/** They stay as they are: they were real debts. */
export const leaveBefore = async (_db: Db, _now: Date): Promise<void> => {}; // not built yet
