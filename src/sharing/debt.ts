import type { Db } from '@/data/db';

// Who has to be paid back for something that is shared? Normally the member who paid it. Not for everything: what a joint account pays is nobody's, so nobody owes a part of it.
// Every place that offers sharing, settles up or acts on a sharing by itself asks here first, and nowhere else decides it.

/** A payment or a credit of the bank, or a fixed cost of this phone. */
export type Paid = { transactionId: number } | { commitmentId: number };
/** Why nothing is owed for it. */
export type NoDebt = 'joint';

/**
 * The rule, read once for a whole page or step: null when it is one member's money, as everything is today. With a joint account its rows, and the costs that it pays, say `joint`: then there is
 * no Shared switch (canShare), a payment gets no split back (I-4), nothing is shared again (I-5, "Share it again?"), and nothing on that account settles up.
 */
export async function noDebtRule(_db: Db): Promise<(p: Paid) => NoDebt | null> {
  return () => null;
}
