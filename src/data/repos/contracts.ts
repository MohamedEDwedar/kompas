import { asc, eq } from 'drizzle-orm';
import type { ContractKind } from '@/engine/contracts';
import type { Db } from '../db';
import { dropPendingAlerts } from './alerts';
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
  commitmentId: number | null;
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
      commitmentId: contracts.commitmentId,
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

export interface ContractInput { id?: number; label: string; kind: ContractKind; provider: string; commitmentId: number | null; endDate: string | null; noticeDays: number; notes?: string }

/** Phase 6a Task 10 (F24): the ContractEdit sheet's save. Returns the contract's id. */
export async function upsertContract(db: Db, c: ContractInput, now: Date = new Date()): Promise<number> {
  const values = { label: c.label, kind: c.kind, provider: c.provider, commitmentId: c.commitmentId, endDate: c.endDate, noticeDays: c.noticeDays, notes: c.notes ?? null };
  if (c.id != null) {
    await db.update(contracts).set(values).where(eq(contracts.id, c.id));
    await dropPendingAlerts(db, `contract_expiring:${c.id}:`, now); // the next evaluation writes the new dates
    return c.id;
  }
  const [row] = await db.insert(contracts).values(values).returning({ id: contracts.id });
  return row.id;
}

export async function deactivateContract(db: Db, id: number, now: Date = new Date()): Promise<void> {
  await db.update(contracts).set({ active: 0 }).where(eq(contracts.id, id));
  await dropPendingAlerts(db, `contract_expiring:${id}:`, now);
}
