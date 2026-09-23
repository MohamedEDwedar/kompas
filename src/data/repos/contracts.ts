import { asc, eq } from 'drizzle-orm';
import type { Db } from '../db';
import { commitments, contracts } from '../schema';

export interface ContractRow {
  id: number;
  label: string;
  kind: string;
  provider: string;
  amountCents: number | null;
  endDate: string | null;
  noticeDays: number;
  notes: string | null;
}

export async function listContracts(db: Db): Promise<ContractRow[]> {
  const rows = await db
    .select({
      id: contracts.id,
      label: contracts.label,
      kind: contracts.kind,
      provider: contracts.provider,
      endDate: contracts.endDate,
      noticeDays: contracts.noticeDays,
      notes: contracts.notes,
      amountCents: commitments.amountCents,
    })
    .from(contracts)
    .leftJoin(commitments, eq(contracts.commitmentId, commitments.id))
    .where(eq(contracts.active, 1))
    // Screen/PlanContracts' row order matches the fixture's own id order (Energie, Zorgverzekering,
    // Mobiel, Internet, Autoverzekering) — explicit rather than relying on implicit insertion order
    // (task-5-fix1.md ruling R4).
    .orderBy(asc(contracts.id));
  return rows;
}
