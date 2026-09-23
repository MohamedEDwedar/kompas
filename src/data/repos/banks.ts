import { eq, isNull, count } from 'drizzle-orm';
import type { Db } from '../db';
import { accounts, bankSessions } from '../schema';

// ponytail: reads Phase 0's bank_sessions; Phase 5 Task 1 drops that table and ports both functions to
// bank_connections (unlinked = accounts.connection_id IS NULL).

export interface BankConnectionRow {
  id: number;
  // accounts.provider of the session's accounts ('abnamro', 'bunq', …), null when none is stored yet.
  bankKey: string | null;
  validUntil: string;
  accountCount: number;
}

// Settings → Banken on real data (closeout B): one row per live (not revoked) aggregator session. A session
// names its accounts by aggregator uid (accounts.external_id), which is also how the bank is found.
export async function listBankConnections(db: Db): Promise<BankConnectionRow[]> {
  const [sessions, accs] = await Promise.all([
    db.select().from(bankSessions).where(eq(bankSessions.revoked, 0)),
    db.select({ externalId: accounts.externalId, provider: accounts.provider }).from(accounts),
  ]);
  return sessions.map((s) => {
    let uids: string[] = [];
    try { uids = JSON.parse(s.accountUidsJson) as string[]; } catch { uids = []; }
    const bankKey = accs.find((a) => a.externalId != null && uids.includes(a.externalId))?.provider ?? null;
    return { id: s.id, bankKey, validUntil: s.validUntil, accountCount: uids.length };
  });
}

// Accounts with no aggregator id have no live link: they came from a CAMT import (the prototype's
// "Geïmporteerd (CAMT)" row).
export async function countUnlinkedAccounts(db: Db): Promise<number> {
  const [row] = await db.select({ n: count() }).from(accounts).where(isNull(accounts.externalId));
  return row?.n ?? 0;
}
