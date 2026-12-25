import { and, asc, eq, inArray, isNull, ne } from 'drizzle-orm';
import type { Db } from '../db';
import { accounts, bankConnections, goals } from '../schema';
import { maskIban as mask } from './accounts';
import { followMain } from './jointMain';
import { isJoint } from './jointRows';
import { getClock } from '@/lib/clock';

export type ConnectionStatus = 'active' | 'expiring' | 'expired' | 'revoked' | 'error';
export type AccountKind = 'current' | 'savings' | 'card' | 'credit' | 'other';
export interface ConnectionAccount { id: number; name: string; ibanMasked: string; iban: string; accountKind: string; inBudget: boolean; externalId: string; balanceCents: number | null; balanceAsOf: string | null }
export interface Connection { id: number; aspspName: string; aspspCountry: string; validUntil: string; status: ConnectionStatus; lastSync: string | null; lastError: string | null; accounts: ConnectionAccount[] }

const DAY = 86_400_000;
const EXPIRING_DAYS = 14;

/** Revoked and error stay as stored; otherwise past validUntil → expired, within 14 days → expiring. */
export function deriveStatus(c: { status: string; validUntil: string }, now: Date): ConnectionStatus {
  // A stored expiry (the bank answered 401) holds even before the consent's own date.
  if (c.status === 'revoked' || c.status === 'error' || c.status === 'expired') return c.status;
  const until = c.validUntil.length === 10 ? Date.parse(`${c.validUntil}T23:59:59Z`) : Date.parse(c.validUntil);
  if (until < now.getTime()) return 'expired';
  if (until < now.getTime() + EXPIRING_DAYS * DAY) return 'expiring';
  return 'active';
}

export const maskIban = (iban: string) => mask(iban);

/** Every connection that is not revoked, with its accounts (balances are the ones the last sync cached). */
export async function listConnections(db: Db, now: Date): Promise<Connection[]> {
  const rows = await db.select().from(bankConnections).where(ne(bankConnections.status, 'revoked')).orderBy(asc(bankConnections.id));
  if (!rows.length) return [];
  const accs = await db.select().from(accounts).where(inArray(accounts.connectionId, rows.map((r) => r.id))).orderBy(asc(accounts.id));
  return rows.map((c) => ({
    id: c.id, aspspName: c.aspspName, aspspCountry: c.aspspCountry, validUntil: c.validUntil, status: deriveStatus(c, now), lastSync: c.lastSync, lastError: c.lastError,
    accounts: accs.filter((a) => a.connectionId === c.id).map((a) => ({
      id: a.id, name: a.name, ibanMasked: mask(a.iban), iban: a.iban ?? '', accountKind: a.role, inBudget: a.inBudget === 1, externalId: a.externalId ?? '', balanceCents: a.balanceCents, balanceAsOf: a.balanceAsOf,
    })),
  }));
}

/** The connections without their accounts (Today's first-run step and consent banner): one statement. The status is the stored one. */
export const listConnectionHeads = (db: Db) => db.select().from(bankConnections).where(ne(bankConnections.status, 'revoked')).orderBy(asc(bankConnections.id));

/**
 * How old the bank data is: the oldest last sync of these (not revoked) connections, so that one bank that answers does not
 * hide another that does not. One never synced yet says nothing; null when none was.
 */
export const oldestBankSync = (connections: { lastSync: string | null }[]): string | null =>
  connections.reduce<string | null>((min, c) => (c.lastSync && (!min || Date.parse(c.lastSync) < Date.parse(min)) ? c.lastSync : min), null);

export async function insertConnection(db: Db, c: { aggregator?: string; aspspName: string; aspspCountry: string; validUntil: string; sessionIdRef: string }): Promise<number> {
  const [row] = await db.insert(bankConnections).values({ ...c, createdAt: getClock()().toISOString() }).returning({ id: bankConnections.id });
  return row.id;
}

export async function setConnectionStatus(db: Db, id: number, status: ConnectionStatus, error: string | null = null): Promise<void> {
  await db.update(bankConnections).set({ status, lastError: error }).where(eq(bankConnections.id, id));
}

/** The connection's accounts: matched by aggregator id, else by IBAN (an account a CAMT import made first), else new. */
export async function upsertAccountsForConnection(db: Db, connectionId: number, list: { externalId: string; iban: string; name: string; accountKind: AccountKind }[], aggregator = 'enablebanking'): Promise<number[]> {
  const ids: number[] = [];
  for (const a of list) {
    const [have] = (await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.externalId, a.externalId)))
      .concat(a.iban ? await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.iban, a.iban)) : []);
    if (have) {
      await db.update(accounts).set({ connectionId, externalId: a.externalId, role: a.accountKind, name: a.name }).where(eq(accounts.id, have.id));
      ids.push(have.id);
    } else {
      const [row] = await db.insert(accounts).values({ provider: aggregator, externalId: a.externalId, iban: a.iban || null, name: a.name, role: a.accountKind, inBudget: a.accountKind === 'current' ? 1 : 0, connectionId, createdAt: getClock()().toISOString() }).returning({ id: accounts.id });
      ids.push(row.id);
    }
  }
  await linkBufferToSavings(db, ids, list);
  return ids;
}

// DECISIONS #2: the savings account in the consent backs the Buffer goal. A Buffer made before the bank was
// connected (payday confirmed from a CAMT import) has no balance source yet; the first connected savings
// account becomes it. A source the Buffer already has is never replaced.
async function linkBufferToSavings(db: Db, ids: number[], list: { accountKind: AccountKind }[]): Promise<void> {
  const savingsId = ids.find((_, n) => list[n].accountKind === 'savings');
  if (savingsId == null) return;
  await db.update(goals).set({ savingsAccountId: savingsId }).where(and(eq(goals.isBuffer, 1), eq(goals.active, 1), isNull(goals.savingsAccountId)));
}

/** The accounts that one Count switch goes for: this one, and when it is a joint one every other joint one too (C8). A joint savings account goes by itself. */
export function countsTogether(all: readonly { id: number; role: string; jointSince: string | null; jointUntil: string | null }[], accountId: number): number[] {
  const joint = all.filter((a) => isJoint(a) && a.role !== 'savings').map((a) => a.id);
  return joint.includes(accountId) ? joint : [accountId];
}

export async function setAccountInBudget(db: Db, accountId: number, inBudget: boolean): Promise<void> {
  const all = await db.select({ id: accounts.id, role: accounts.role, jointSince: accounts.jointSince, jointUntil: accounts.jointUntil }).from(accounts);
  await db.update(accounts).set({ inBudget: inBudget ? 1 : 0 }).where(inArray(accounts.id, countsTogether(all, accountId)));
  if (all.some((a) => a.id === accountId && isJoint(a))) await followMain(db);
}

/** The connections that hold an account. */
export async function connectionsWithAccounts(db: Db): Promise<number[]> {
  return (await db.selectDistinct({ id: accounts.connectionId }).from(accounts)).flatMap((r) => r.id ?? []);
}

/** The connection goes; its accounts and their transactions stay (history is the owner's). */
export async function deleteConnection(db: Db, id: number): Promise<void> {
  await db.update(accounts).set({ connectionId: null }).where(and(eq(accounts.connectionId, id)));
  await db.delete(bankConnections).where(eq(bankConnections.id, id));
}
