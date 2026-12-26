import { sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { amsterdamStamp } from '@/lib/dates';
import { log } from '@/lib/log';
import { linkRecurringTransactions } from '@/data/repos/planWrite';
import { refreshWishReminders } from '@/services/wishes/reminders';
import { buildAlertContext } from './context';
import { evaluate } from './evaluate';
import { settleFixedCostAlerts } from './settle';

// Performance A: the rules are pure in the database and the clock. A sync that finds the database as the last
// evaluation left it (SQLite's total_changes() on the connection: no row written since, by anyone) within the same
// Amsterdam hour would raise nothing new, so it does not build the context again (~30 reads). Any write, a new hour or
// new transactions from this sync run it as before.
const lastRun = new WeakMap<Db, { changes: number; hour: string }>();
const totalChanges = async (db: Db) => Number((await db.values<[number]>(sql`select total_changes()`))[0]?.[0] ?? -1);

// Linking, settling and the days of the wishes only prepare: a throw there must not silence every alert. The error's name only is logged,
// its message can quote a row.
async function guarded<T>(what: string, fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (e) {
    log.warn(what, e instanceof Error ? e.name : 'Error');
    return undefined;
  }
}

// The sync's alert step (phone spec §12.1: every alert is evaluated at sync). Phase 5 introduced this entry point;
// Phase 6a builds the rule context and runs the pure rules (rules.ts). Returns how many alerts were new;
// onClosed is called when rows were closed instead (the screens refresh for that too), onDropped when a reminder that the phone may have planned is gone.
export async function evaluateAlerts(db: Db, now: Date, extras: { newTransactionIds: number[]; onClosed?: () => void; onDropped?: () => void } = { newTransactionIds: [] }): Promise<number> {
  const hour = amsterdamStamp(now).slice(0, 13);
  const before = await totalChanges(db);
  const last = lastRun.get(db);
  if (!extras.newTransactionIds.length && last && last.changes === before && last.hour === hour) return 0;
  // New rows are linked to their fixed cost before the rules look (C10), and settle what was open about it.
  if (extras.newTransactionIds.length) {
    await guarded('alerts.link failed', () => linkRecurringTransactions(db));
    if (await guarded('alerts.settle failed', () => settleFixedCostAlerts(db, now))) extras.onClosed?.();
  }
  const silentWishes = await guarded('alerts.wishes failed', () => refreshWishReminders(db, now, extras.onDropped));
  const inserted = (await evaluate(db, await buildAlertContext(db, now, { ...extras, silentWishes }))).inserted;
  lastRun.set(db, { changes: await totalChanges(db), hour });
  return inserted;
}
