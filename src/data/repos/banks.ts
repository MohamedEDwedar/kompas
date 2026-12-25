import { asc, count, isNull, ne } from 'drizzle-orm';
import type { Db } from '../db';
import { accounts, bankConnections } from '../schema';

export interface BankConnectionRow {
  id: number;
  // accounts.provider of the connection's accounts ('abnamro', 'bunq', …), null when none is stored yet.
  bankKey: string | null;
  validUntil: string;
  accountCount: number;
  // Phase 5: the bank's own name and the stored status (a 401 marks it expired before its date).
  aspspName: string;
  status: string;
  // Settings → Sources' status line.
  aspspCountry: string;
  lastSync: string | null;
}

// Settings → Banken on real data: one row per connection that is not revoked (Phase 5: bank_connections),
// with its accounts through accounts.connection_id.
export async function listBankConnections(db: Db): Promise<BankConnectionRow[]> {
  const [rows, accs] = await Promise.all([
    db.select().from(bankConnections).where(ne(bankConnections.status, 'revoked')),
    db.select({ connectionId: accounts.connectionId, provider: accounts.provider }).from(accounts),
  ]);
  return rows.map((c) => {
    const mine = accs.filter((a) => a.connectionId === c.id);
    return { id: c.id, bankKey: mine[0]?.provider ?? null, validUntil: c.validUntil, accountCount: mine.length, aspspName: c.aspspName, status: c.status, aspspCountry: c.aspspCountry, lastSync: c.lastSync };
  });
}

// Accounts with no connection have no live link: they came from a CAMT import (the prototype's
// "Geïmporteerd (CAMT)" row), or their connection was removed.
export async function countUnlinkedAccounts(db: Db): Promise<number> {
  const [row] = await db.select({ n: count() }).from(accounts).where(isNull(accounts.connectionId));
  return row?.n ?? 0;
}

/** Those accounts: the page behind the row (Screen/SettingsBankImported). */
export const listUnlinkedAccounts = (db: Db) => db.select().from(accounts).where(isNull(accounts.connectionId)).orderBy(asc(accounts.id));
