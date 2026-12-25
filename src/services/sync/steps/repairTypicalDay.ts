import { eq, isNotNull } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { atomic } from '@/data/atomic';
import { closeOpenMissing, dropPendingAlerts } from '@/data/repos/alerts';
import { getSetting, setSetting } from '@/data/repos/settings';
import { syncCommitmentSplit } from '@/data/repos/split';
import { commitments, incomeSources } from '@/data/schema';
import { aroundMonthEnd, typicalDay, type Candidate } from '@/engine/recurring';
import { log } from '@/lib/log';

export const TYPICAL_DAY_MARKER = 'recurring.day.v1';

/**
 * The day a detected row should have, or null when the stored one stays: it is not in the middle of the month, the owner changed the row
 * or made it, or a booking of the series was not near a month's end after all. Only days on which nothing was ever booked are replaced.
 */
function rightDay(kind: Candidate['kind'], stored: number | null, cadence: string, month: number | null, json: string | null): number | null {
  if (stored == null || stored < 8 || stored > 23) return null;
  let d: { edited?: unknown; manual?: unknown; dates?: unknown } | null;
  try { d = JSON.parse(json ?? 'null') as typeof d; } catch { return null; }
  if (!d || d.edited || d.manual || !Array.isArray(d.dates)) return null;
  const dates = d.dates.filter((x): x is string => typeof x === 'string');
  if (!aroundMonthEnd(dates)) return null;
  if (cadence !== 'yearly') return typicalDay(dates, kind);
  return dates.some((x) => Number(x.slice(5, 7)) === month) ? typicalDay(dates, kind, month) : null;
}

/**
 * Once (25 Dec 2026): detection took the plain median of the days of the month, so a cost or a salary booked on both sides of a month's end
 * got a day in the middle of it, and a recorded row keeps its day. The payday follows its income only when the app chose it. Each row by
 * itself, by id in the log; a row put right no longer meets the condition, so a run that was stopped can start again.
 */
export async function repairTypicalDay(db: Db, now: Date): Promise<{ plan: boolean; payday: boolean }> {
  const out = { plan: false, payday: false };
  if ((await getSetting<string>(db, TYPICAL_DAY_MARKER)) === 'done') return out;
  for (const c of await db.select().from(commitments).where(isNotNull(commitments.merchantKey))) {
    const day = rightDay('commitment', c.dueDay, c.cadence, c.dueMonth, c.detectedJson);
    if (day == null) continue;
    await atomic(db, async () => {
      await db.update(commitments).set({ dueDay: day }).where(eq(commitments.id, c.id));
      // What was said because of the wrong day: "did not come through", and a notice still to come.
      await closeOpenMissing(db, c.id, now);
      await dropPendingAlerts(db, `commitment_due:${c.id}:`, now);
    });
    await syncCommitmentSplit(db, c.id, now); // a shared cost's split follows, as after an edit
    log.info('repair.typicalDay fixed cost', { commitment: c.id, from: c.dueDay, to: day });
    out.plan = true;
  }
  const chosenByApp = (await getSetting<string>(db, 'payday.source')) === 'detected';
  for (const i of await db.select().from(incomeSources).where(isNotNull(incomeSources.merchantKey))) {
    if (i.isPrimary && !chosenByApp) continue; // its day is the payday the owner set
    const day = rightDay('income', i.dayOfMonth, i.cadence, i.month, i.detectedJson);
    if (day == null) continue;
    const payday = i.isPrimary === 1 && (await getSetting<number>(db, 'payday')) === i.dayOfMonth;
    await atomic(db, async () => {
      await db.update(incomeSources).set({ dayOfMonth: day }).where(eq(incomeSources.id, i.id));
      if (payday) await setSetting(db, 'payday', day);
    });
    log.info('repair.typicalDay income', { income: i.id, from: i.dayOfMonth, to: day, payday });
    out.plan = true;
    if (payday) out.payday = true;
  }
  await setSetting(db, TYPICAL_DAY_MARKER, 'done');
  return out;
}
