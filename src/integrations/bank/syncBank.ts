import { desc, eq } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { accounts, bankConnections, transactions } from '@/data/schema';
import { listConnections, setConnectionStatus } from '@/data/repos/bankConnections';
import { getSetting, setSetting } from '@/data/repos/settings';
import { addDays, toIso } from '@/lib/dateMath';
import { log } from '@/lib/log';
import { recordCall, shouldCall, type CallLog } from '@/services/sync/throttle';
import { EbError, type EbBalance, type EbClient } from './enableBanking';
import { mapEbTransaction, parseCents } from './mapTransaction';

export type AccountSyncStatus = 'ok' | 'throttled' | 'cap' | 'error';
export interface SyncBankResult {
  perConnection: { connectionId: number; accounts: { accountId: number; inserted: number; skipped: number; status: AccountSyncStatus; error?: string }[] }[];
  newTransactionIds: number[];
}

const HISTORY_DAYS = 180;
const OVERLAP_DAYS = 7;
const MAX_PAGES = 50;

// The closing booked balance, else the first one the bank reports; a signed amount string.
function pickBalance(list: EbBalance[]): number | null {
  const b = list.find((x) => /^(CLBD|closingBooked)$/i.test(x.balance_type)) ?? list[0];
  if (!b) return null;
  const raw = b.balance_amount.amount.trim();
  const cents = parseCents(raw.replace(/^-/, ''));
  return cents == null ? null : raw.startsWith('-') ? -cents : cents;
}

/**
 * Every connection not expired or revoked, every account: new booked transactions since a week before the
 * newest one (180 days back the first time), following continuation keys, inserted once by dedupe hash;
 * then the balance. One account's failure never stops the loop: 429 → throttled, 401 → the connection has
 * expired, anything else → error kept on the connection.
 */
export async function syncBank(db: Db, deps: { client: EbClient; now: Date; force: boolean }): Promise<SyncBankResult> {
  const { client, now, force } = deps;
  const out: SyncBankResult = { perConnection: [], newTransactionIds: [] };
  for (const c of await listConnections(db, now)) {
    // A connection in error (a sync that failed, e.g. offline on open) is retried; expired and revoked ones
    // wait for the owner to renew.
    if (c.status === 'expired' || c.status === 'revoked') continue;
    const row: SyncBankResult['perConnection'][number] = { connectionId: c.id, accounts: [] };
    out.perConnection.push(row);
    let expired = false;
    for (const a of c.accounts) {
      if (expired || !a.externalId) continue;
      const logKey = `bank.calls.${c.id}.${a.id}`;
      const lastKey = `bank.lastSuccess.${a.id}`;
      const calls = (await getSetting<CallLog>(db, logKey)) ?? {};
      const gate = shouldCall({ lastSuccess: await getSetting<string>(db, lastKey), force, now, log: calls });
      if (!gate.ok) {
        row.accounts.push({ accountId: a.id, inserted: 0, skipped: 0, status: gate.reason });
        continue;
      }
      await setSetting(db, logKey, recordCall(calls, now));
      let reached = false;
      try {
        const [newest] = await db.select({ d: transactions.bookingDate }).from(transactions).where(eq(transactions.accountId, a.id)).orderBy(desc(transactions.bookingDate)).limit(1);
        const from = newest ? addDays(newest.d, -OVERLAP_DAYS) : addDays(toIso(now), -HISTORY_DAYS);
        let inserted = 0;
        let skipped = 0;
        let key: string | undefined;
        for (let page = 0; page < MAX_PAGES; page++) {
          const r = await client.transactions(a.externalId, from, key);
          reached = true;
          const rows = r.transactions.map((t) => mapEbTransaction(t, { id: a.id, iban: a.iban, aspspName: c.aspspName }, now)).filter((x): x is NonNullable<typeof x> => x != null);
          skipped += r.transactions.length - rows.length;
          for (const x of rows) {
            const [ins] = await db.insert(transactions).values(x).onConflictDoNothing().returning({ id: transactions.id });
            if (ins) {
              inserted++;
              out.newTransactionIds.push(ins.id);
            } else skipped++;
          }
          if (!r.continuation_key) break;
          key = r.continuation_key;
        }
        const cents = pickBalance(await client.balances(a.externalId));
        if (cents != null) await db.update(accounts).set({ balanceCents: cents, balanceAsOf: now.toISOString() }).where(eq(accounts.id, a.id));
        await setSetting(db, lastKey, now.toISOString());
        await db.update(bankConnections).set({ lastSync: now.toISOString() }).where(eq(bankConnections.id, c.id));
        row.accounts.push({ accountId: a.id, inserted, skipped, status: 'ok' });
      } catch (e) {
        const status = e instanceof EbError ? e.status : 0;
        log.warn('bank sync failed', { connectionId: c.id, accountId: a.id, status });
        // No answer at all (offline, DNS) before any call got through: the bank was never accessed, so the
        // attempt does not count toward the daily cap.
        if (e instanceof EbError && e.status === 0 && !reached) await setSetting(db, logKey, calls);
        if (status === 429) {
          row.accounts.push({ accountId: a.id, inserted: 0, skipped: 0, status: 'throttled' });
        } else if (status === 401) {
          await setConnectionStatus(db, c.id, 'expired', 'unauthorized');
          row.accounts.push({ accountId: a.id, inserted: 0, skipped: 0, status: 'error', error: 'expired' });
          expired = true;
        } else {
          const error = e instanceof Error ? e.message : String(e);
          await setConnectionStatus(db, c.id, 'error', error);
          row.accounts.push({ accountId: a.id, inserted: 0, skipped: 0, status: 'error', error });
        }
      }
    }
    // A run in which every account synced clears an earlier error; one still failing keeps it.
    if (c.status === 'error' && !expired && row.accounts.length > 0 && row.accounts.every((a) => a.status === 'ok')) await setConnectionStatus(db, c.id, 'active');
  }
  return out;
}
