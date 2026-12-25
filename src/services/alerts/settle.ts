import { sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { closeAlerts, closeAndFreeAlerts } from '@/data/repos/alerts';
import type { CommitmentRow } from '@/engine/budget';
import { aliveSince } from './context';
import { isAboutRecorded } from './priceRise';

/**
 * C10: run after new debits are linked and before the rules. An open "did not come through" closes when its cost has a
 * debit since `aliveSince`; an open price rise closes when a normal payment is booked in its window (the larger debit was an
 * extra purchase) or any time later (it was a one-off), and the same new price is told again when it comes back. One read, at most two writes; no "No" is kept. Returns how many closed. A deleted cost's row is left as it is.
 */
export async function settleFixedCostAlerts(db: Db, now: Date): Promise<number> {
  const rows = await db.values<[string, string, string, string | null, string, CommitmentRow['cadence'] | null]>(sql`
    select a.kind, a.dedupe_key, a.payload_json,
      (select max(t.booking_date) from transactions t where t.commitment_id = json_extract(a.payload_json, '$.commitmentId') and t.amount_cents < 0),
      (select json_group_array(-t.amount_cents) from transactions t where t.commitment_id = json_extract(a.payload_json, '$.commitmentId') and t.amount_cents < 0
        and t.booking_date >= json_extract(a.payload_json, '$.windowFrom')),
      (select c.cadence from commitments c where c.id = json_extract(a.payload_json, '$.commitmentId'))
    from alerts a where a.acknowledged_at is null and a.kind in ('commitment_missing', 'commitment_price_rise')`);
  const done = rows.flatMap(([kind, key, json, newest, since, cadence]) => {
    const p = JSON.parse(json) as { expectedDate?: unknown; fromCents?: unknown };
    const settled = kind === 'commitment_missing'
      ? typeof p.expectedDate === 'string' && cadence != null && newest != null && newest >= aliveSince(p.expectedDate, cadence)
      : (JSON.parse(since) as number[]).some((cents) => isAboutRecorded(Number(p.fromCents), cents));
    return settled ? [{ kind, key }] : [];
  });
  const keys = (rise: boolean) => done.flatMap((d) => ((d.kind === 'commitment_price_rise') === rise ? [d.key] : []));
  await closeAlerts(db, keys(false), now);
  await closeAndFreeAlerts(db, keys(true), now);
  return done.length;
}
