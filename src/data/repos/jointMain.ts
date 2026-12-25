import { sql } from 'drizzle-orm';
import type { Db } from '../db';
import { isSalary, MAIN_ASIDE } from './jointPlan';
import { JOINT_COUNTS } from './jointRows';
import { setPrimaryIncome } from './planWrite';
import { deleteSetting, getSetting, setSetting } from './settings';

type Row = [id: number, primary: number, onJoint: number, cents: number, cadence: string, kind: string | null, payer: string | null, counts: number];

/**
 * The main income after a joint account was marked, was unmarked or got another Count (C8, J-3). The period follows the main income, so while the joint account stands aside that cannot be what comes in on
 * it: it can be the partner's salary. The largest salary on an account of my own takes its place, and the first one comes back when the joint account counts again. Without a salary of my own nothing
 * moves until one is found (planWrite.ts upsertCandidates). A payday that the owner chose is never touched.
 */
export async function followMain(db: Db): Promise<void> {
  if ((await getSetting<string>(db, 'payday.source')) !== 'detected') return;
  const rows = (await db.values<Row>(sql`select i.id, i.is_primary, i.on_joint, i.amount_cents, i.cadence, case when json_valid(i.detected_json) then json_extract(i.detected_json, '$.kind') end,
      (select t.counterparty_name from transactions t where t.income_source_id = i.id and t.amount_cents > 0 order by t.booking_date desc, t.id desc limit 1), ${JOINT_COUNTS}
    from income_sources i where i.active = 1 and i.confirmed = 1 order by i.amount_cents desc, i.id`)) as unknown as Row[];
  const aside = (r: Row) => !!r[2] && !r[7], main = rows.find((r) => !!r[1]), was = await getSetting<number>(db, MAIN_ASIDE);
  if (main && aside(main)) {
    const own = rows.find((r) => !r[2] && r[4] === 'monthly' && isSalary(r[5], r[6]));
    if (!own) return;
    await setSetting(db, MAIN_ASIDE, Number(main[0]));
    await setPrimaryIncome(db, Number(own[0]), 'detected');
  } else if (was != null) {
    const back = rows.find((r) => Number(r[0]) === was);
    if (back && aside(back)) return;
    await deleteSetting(db, MAIN_ASIDE);
    if (back && back !== main) await setPrimaryIncome(db, was, 'detected');
  }
}
