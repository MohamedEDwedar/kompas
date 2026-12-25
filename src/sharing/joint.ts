import type { Db } from '@/data/db';
import { getSetting, setSetting } from '@/data/repos/settings';
import { settledOnJoint } from '@/data/repos/settleRows';
import { endCostsOfJoint, endJointBills, jointBills, type JointBill } from '@/data/repos/sharedCosts';
import { endJointPayments, jointPayments } from '@/data/repos/split';
import { getHousehold } from './repo';
import { undoSettlement } from './settleUp';
import { withShareLock } from './sync';

// What was shared and settled up on a joint account before the owner marked it as one (C8, D-4). Nobody owed anything for it, but the balance says so on both phones, and it may
// have been paid since: so the owner is asked, and nothing is taken back by itself. It can also have been an account of the owner alone then, with real debts on it: those are left (M-7).
// To ask whenever there is something: a debit from before the mark can come in weeks after it (M-8). No figure of this phone is corrected for it either way (data/repos/myShare.ts).

const LEFT = 'share.joint.left'; // what the owner left as it is, one name for each; of this phone, and gone with the household (`share.%`)
const NAME = { payment: (p: { purchaseId: number }) => `p:${p.purchaseId}`, bill: (b: JointBill) => `b:${b.costId}:${b.due}`, settled: (shareId: string) => `s:${shareId}` };

/** `payments`: shared payments and bills of shared costs that the account paid. `settled`: settle-ups that were money put on it, or that came from it. */
export interface BeforeJoint { payments: number; settled: number }

interface Found { payments: { purchaseId: number }[]; bills: JointBill[]; settled: string[] }
async function found(db: Db, me: string, now: Date): Promise<Found> {
  const left = new Set((await getSetting<string[]>(db, LEFT)) ?? []);
  return {
    payments: (await jointPayments(db)).filter((p) => !left.has(NAME.payment(p))),
    bills: (await jointBills(db, now)).filter((b) => !left.has(NAME.bill(b))),
    settled: (await settledOnJoint(db, me)).filter((s) => !left.has(NAME.settled(s))),
  };
}
const count = (f: Found): BeforeJoint => ({ payments: f.payments.length + f.bills.length, settled: f.settled.length });

/** What there is to ask about, without what the owner has left as it is. Reads only. */
export async function beforeJoint(db: Db, now: Date): Promise<BeforeJoint> {
  const h = await getHousehold(db);
  return h ? count(await found(db, h.myMemberId, now)) : { payments: 0, settled: 0 };
}

/** "Take them back": from today the others owe nothing for those payments, and what was settled by mistake is owed again. Only what this phone paid or received; the other phone asks its own owner. */
export async function takeBackBefore(db: Db, now: Date): Promise<BeforeJoint> {
  const h = await getHousehold(db);
  if (!h) return { payments: 0, settled: 0 };
  const over = await withShareLock(async () => {
    await endCostsOfJoint(db, now); // first, so that a cost which runs is noted as taken over
    const f = await found(db, h.myMemberId, now);
    await endJointPayments(db, f.payments, now);
    await endJointBills(db, f.bills, now);
    return f;
  });
  let settled = 0;
  for (const shareId of over.settled) if (await undoSettlement(db, shareId, now)) settled++;
  return { ...count(over), settled };
}

/** It was an account of the owner alone then: they stay as they are, and are not asked about again. */
export async function leaveBefore(db: Db, now: Date): Promise<void> {
  const h = await getHousehold(db);
  if (!h) return;
  const f = await found(db, h.myMemberId, now);
  await setSetting(db, LEFT, [...((await getSetting<string[]>(db, LEFT)) ?? []), ...f.payments.map(NAME.payment), ...f.bills.map(NAME.bill), ...f.settled.map(NAME.settled)]);
}
