import { and, asc, eq, isNotNull, like } from 'drizzle-orm';
import type { ContractGuess, ContractKind } from '@/engine/contracts';
import type { Db } from '../db';
import { dropPendingAlerts } from './alerts';
import { commitments, contracts, settings } from '../schema';
import { setSetting } from './settings';
import { band } from '@/engine/bands';
import { RECURRING_TASK } from '@/engine/classifierTasks';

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

// Plan → Contracts → Suggested (Oct 2026): a fixed cost Jev reads, at its act band, as a contract to manage (the
// recurring kind fan-out's `contract` answer, kept in detected_json), with no active contract linked yet and not
// marked "Not a contract".
const CONTRACT_OF: Partial<Record<ContractGuess, ContractKind>> = { energy: 'energie', health_insurance: 'zorg', phone: 'telefoon', internet: 'internet', other_insurance: 'verzekering', other_contract: 'anders' }; // not a category key
const NOT_CONTRACT = 'contracts.notContract.';
const PER_MONTH = { monthly: 1, quarterly: 3, yearly: 12 } as const;
/** `amountCents`: per month (a yearly premium divided by 12). */
export interface ContractSuggestion { commitmentId: number; merchantKey: string; kind: ContractKind; provider: string; amountCents: number }

export async function listContractSuggestions(db: Db): Promise<ContractSuggestion[]> {
  const fixed = await db
    .select({ id: commitments.id, merchantKey: commitments.merchantKey, label: commitments.label, amountCents: commitments.amountCents, cadence: commitments.cadence, detectedJson: commitments.detectedJson })
    .from(commitments)
    .where(and(eq(commitments.active, 1), isNotNull(commitments.merchantKey), isNotNull(commitments.detectedJson)))
    .orderBy(asc(commitments.id));
  const linked = new Set((await db.select({ id: contracts.commitmentId }).from(contracts).where(eq(contracts.active, 1))).map((r) => r.id));
  const hidden = new Set((await db.select({ key: settings.key }).from(settings).where(like(settings.key, `${NOT_CONTRACT}%`))).map((r) => r.key.slice(NOT_CONTRACT.length)));
  return fixed.flatMap((c) => {
    if (linked.has(c.id) || hidden.has(c.merchantKey!)) return [];
    const d = JSON.parse(c.detectedJson!) as { contract?: ContractGuess | null; contractConfidence?: number | null };
    const kind = d.contract ? CONTRACT_OF[d.contract] : undefined;
    if (!kind || d.contractConfidence == null || band(RECURRING_TASK, d.contractConfidence) !== 'act') return [];
    return [{ commitmentId: c.id, merchantKey: c.merchantKey!, kind, provider: c.label, amountCents: Math.round(Math.abs(c.amountCents) / PER_MONTH[c.cadence]) }];
  });
}

/** "Not a contract": the suggestion never comes back for this payee. */
export async function dismissContractSuggestion(db: Db, merchantKey: string): Promise<void> {
  await setSetting(db, NOT_CONTRACT + merchantKey, true);
}

/** The owner deletes a contract (dialog "Delete this contract?"): it stops with its reminders, and its fixed cost is not suggested as a contract again. The fixed cost stays. */
export async function removeContract(db: Db, id: number, now: Date = new Date()): Promise<void> {
  const [row] = await db.select({ key: commitments.merchantKey }).from(contracts).leftJoin(commitments, eq(contracts.commitmentId, commitments.id)).where(eq(contracts.id, id));
  await deactivateContract(db, id, now);
  if (row?.key) await dismissContractSuggestion(db, row.key);
}
