import { and, desc, eq, gte, ne } from 'drizzle-orm';
import { atomic } from '@/data/atomic';
import type { Db } from '@/data/db';
import { accounts, bankConnections, transactions } from '@/data/schema';
import { listConnections, setConnectionStatus } from '@/data/repos/bankConnections';
import { getSetting, setSetting } from '@/data/repos/settings';
import { addDays, amsterdamDay } from '@/lib/dateMath';
import { log } from '@/lib/log';
import { sha256Hex } from '@/lib/hash';
import { recordCall, shouldCall, type CallLog } from '@/services/sync/throttle';
import { bankTransactionToRow } from './mapTransaction';
import { bankConfig } from './registry';
import { BankAuthError, BankNetworkError, BankRateLimited, type BankAggregator } from './types';

export type AccountSyncStatus = 'ok' | 'throttled' | 'cap' | 'error';
export interface SyncBankResult {
  perConnection: { connectionId: number; accounts: { accountId: number; inserted: number; skipped: number; status: AccountSyncStatus; error?: string }[] }[];
  newTransactionIds: number[];
}

const OVERLAP_DAYS = 7;
const MAX_PAGES = 50;

/**
 * Every connection not expired or revoked, every account: new booked transactions since a week before the
 * newest one of the bank's or a statement's (180 days back the first time), following continuation keys, all pages inserted together,
 * once by dedupe hash: half a fetch would move the start of the next one past the pages that are missing. Then the balance. One account's failure never stops the loop: 429 → throttled, 401 → the connection has
 * expired, anything else → error kept on the connection.
 */
export async function syncBank(db: Db, deps: { aggregator: BankAggregator; now: Date; force: boolean }): Promise<SyncBankResult> {
  const { aggregator: agg, now, force } = deps;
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
        // A 'manual' row (a pay-later order's spend) is no booking of the bank's: starting from it would skip the debits before it for good.
        const [newest] = await db.select({ d: transactions.bookingDate }).from(transactions).where(and(eq(transactions.accountId, a.id), ne(transactions.source, 'manual'))).orderBy(desc(transactions.bookingDate)).limit(1);
        const from = newest ? addDays(newest.d, -OVERLAP_DAYS) : addDays(amsterdamDay(now), -bankConfig.historyDays);
        let skipped = 0;
        let key: string | undefined;
        const fresh: (typeof transactions.$inferInsert)[] = [];
        // What the window already holds. A statement import's rows carry another hash than a sync's, and an older sync
        // hashed without the bank's reference: a row matching one of them (same day and amount, and an equal normalised
        // description for an import's, or the same bank reference) is the same booking, not a new one. Counted, so two
        // equal bookings are matched by two stored ones.
        const norm = (s: string) => s.toUpperCase().replace(/\s+/g, ' ').trim();
        const imported = new Map<string, number>();
        const refs = new Set<string>();
        for (const e of await db.select({ d: transactions.bookingDate, c: transactions.amountCents, t: transactions.descriptionRaw, s: transactions.source, r: transactions.externalRef }).from(transactions).where(and(eq(transactions.accountId, a.id), gte(transactions.bookingDate, from)))) {
          if (e.s === 'camt') imported.set(`${e.d}|${e.c}|${norm(e.t)}`, (imported.get(`${e.d}|${e.c}|${norm(e.t)}`) ?? 0) + 1);
          if (e.r) refs.add(e.r);
        }
        const sameRun = new Map<string, number>(); // equal bookings without a bank reference: the n-th gets its own hash
        for (let page = 0; page < MAX_PAGES; page++) {
          const r = await agg.transactions(a.externalId, from, key);
          reached = true;
          const rows = r.items.map((t) => bankTransactionToRow(t, { id: a.id, iban: a.iban, aspspName: c.aspspName }, agg.id, now)).filter((x): x is NonNullable<typeof x> => x != null);
          skipped += r.items.length - rows.length;
          for (const x of rows) {
            if (x.externalRef) {
              if (refs.has(x.externalRef)) { skipped++; continue; }
            } else {
              const n = sameRun.get(x.dedupeHash) ?? 0;
              sameRun.set(x.dedupeHash, n + 1);
              if (n > 0) x.dedupeHash = sha256Hex(`${x.dedupeHash}|${n}`);
            }
            const k = `${x.bookingDate}|${x.amountCents}|${norm(x.descriptionRaw)}`;
            const left = imported.get(k) ?? 0;
            if (left > 0) { imported.set(k, left - 1); skipped++; continue; }
            fresh.push(x);
          }
          if (!r.cursor) break;
          key = r.cursor;
        }
        const added = await atomic(db, async () => {
          const ids: number[] = [];
          for (const x of fresh) for (const t of await db.insert(transactions).values(x).onConflictDoNothing().returning({ id: transactions.id })) ids.push(t.id);
          return ids;
        });
        const inserted = added.length;
        skipped += fresh.length - inserted;
        for (const id of added) out.newTransactionIds.push(id);
        // The closing booked balance, else the first one the bank reports.
        const balances = await agg.balances(a.externalId);
        const cents = (balances.find((b) => b.type === 'closing_booked') ?? balances[0])?.cents;
        if (cents != null) await db.update(accounts).set({ balanceCents: cents, balanceAsOf: now.toISOString() }).where(eq(accounts.id, a.id));
        await setSetting(db, lastKey, now.toISOString());
        await db.update(bankConnections).set({ lastSync: now.toISOString() }).where(eq(bankConnections.id, c.id));
        row.accounts.push({ accountId: a.id, inserted, skipped, status: 'ok' });
      } catch (e) {
        log.warn('bank sync failed', { connectionId: c.id, accountId: a.id, error: e instanceof Error ? e.name : 'unknown', status: (e as { status?: unknown }).status });
        // No answer at all (offline, DNS) before any call got through: the bank was never accessed, so the
        // attempt does not count toward the daily cap.
        if (e instanceof BankNetworkError && !reached) await setSetting(db, logKey, calls);
        if (e instanceof BankRateLimited) {
          row.accounts.push({ accountId: a.id, inserted: 0, skipped: 0, status: 'throttled' });
        } else if (e instanceof BankAuthError) {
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
