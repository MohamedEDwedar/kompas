import type { Db } from '@/data/db';
import { jointAmong } from '@/data/repos/jointRows';

// Who has to be paid back for something that is shared? Normally the member who paid it. Not for everything: what a joint account pays is nobody's, so nobody owes a part of it.
// Every place that offers sharing, settles up or acts on a sharing by itself asks here first, and nowhere else decides it.

/** A payment or a credit of the bank, or a fixed cost of this phone. */
export type Paid = { transactionId: number } | { commitmentId: number };
/** Why nothing is owed for it. */
export type NoDebt = 'joint';

/**
 * The rule for the things in `about`, read in one statement: null when it is one member's money. A row of the bank on a joint account says `joint`, and so does a fixed cost that such an account
 * paid last, or by which one of us puts money on it: then there is no Shared switch (canShare) and a payment gets no split back (I-4). Statements that go through many rows have the same rule as
 * a condition (data/repos/jointRows.ts): nothing on that account is offered, recorded or linked as a settle-up, and what it paid is never asked to be shared again (I-5).
 */
export async function noDebtRule(db: Db, about: readonly Paid[]): Promise<(p: Paid) => NoDebt | null> {
  const joint = await jointAmong(db, { transactions: about.flatMap((p) => ('transactionId' in p ? [p.transactionId] : [])), commitments: about.flatMap((p) => ('commitmentId' in p ? [p.commitmentId] : [])) });
  return (p) => (('transactionId' in p ? joint.transactions.has(p.transactionId) : joint.commitments.has(p.commitmentId)) ? 'joint' : null);
}
