import { eq, isNotNull } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { atomic } from '@/data/atomic';
import { closeOldNotices } from '@/data/repos/alerts';
import { getSetting, setSetting } from '@/data/repos/settings';
import { syncCommitmentSplit } from '@/data/repos/split';
import { commitments, incomeSources } from '@/data/schema';
import { aroundMonthEnd, usualDue, type Cadence, type Candidate } from '@/engine/recurring';
import { log } from '@/lib/log';

export const TYPICAL_DAY_MARKER = 'recurring.day.v1';

/**
 * The day a detected row should have, and the month of a quarterly or yearly one with it (`usualDue`); null when the stored ones stay: the day is
 * not in the middle of the month, the owner changed the row or made it, or a booking of the series was not near a month's end after all. Only days
 * on which nothing was ever booked are replaced. The month of a wrong day is wrong or missing too: migration 0045 worked it out from that day.
 */
function rightDue(kind: Candidate['kind'], stored: number | null, cadence: Cadence, month: number | null, json: string | null): { day: number; month: number | null } | null {
  if (stored == null || stored < 8 || stored > 23) return null;
  let d: { edited?: unknown; manual?: unknown; dates?: unknown } | null;
  try { d = JSON.parse(json ?? 'null') as typeof d; } catch { return null; }
  if (!d || d.edited || d.manual || !Array.isArray(d.dates)) return null;
  const dates = d.dates.filter((x): x is string => typeof x === 'string');
  if (!aroundMonthEnd(dates)) return null;
  if (cadence === 'yearly' && month != null && !dates.some((x) => Number(x.slice(5, 7)) === month)) return null;
  return usualDue(dates, kind, cadence);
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
    const due = rightDue('commitment', c.dueDay, c.cadence, c.dueMonth, c.detectedJson);
    if (!due) continue;
    await atomic(db, async () => {
      await db.update(commitments).set({ dueDay: due.day, dueMonth: due.month }).where(eq(commitments.id, c.id));
      await closeOldNotices(db, c.id, now); // what was said because of the wrong day
    });
    await syncCommitmentSplit(db, c.id, now); // a shared cost's split follows, as after an edit
    log.info('repair.typicalDay fixed cost', { commitment: c.id, from: c.dueDay, to: due.day, ...(due.month != null && { month: due.month }) });
    out.plan = true;
  }
  const chosenByApp = (await getSetting<string>(db, 'payday.source')) === 'detected';
  for (const i of await db.select().from(incomeSources).where(isNotNull(incomeSources.merchantKey))) {
    if (i.isPrimary && !chosenByApp) continue; // its day is the payday the owner set
    const due = rightDue('income', i.dayOfMonth, i.cadence === 'yearly' ? 'yearly' : 'monthly', i.month, i.detectedJson);
    if (!due) continue;
    const { day, month } = due;
    const payday = i.isPrimary === 1 && (await getSetting<number>(db, 'payday')) === i.dayOfMonth;
    await atomic(db, async () => {
      await db.update(incomeSources).set({ dayOfMonth: day, month }).where(eq(incomeSources.id, i.id));
      if (payday) await setSetting(db, 'payday', day);
    });
    log.info('repair.typicalDay income', { income: i.id, from: i.dayOfMonth, to: day, payday });
    out.plan = true;
    if (payday) out.payday = true;
  }
  await setSetting(db, TYPICAL_DAY_MARKER, 'done');
  return out;
}
