import { sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { closeAlerts } from '@/data/repos/alerts';
import { aliveSince } from './context';
import { isAboutRecorded } from './priceRise';

/**
 * C10: run after new debits are linked and before the rules. An open "did not come through" closes when its cost has a
 * debit since `aliveSince`; an open price rise closes when a normal payment lands in its window (the larger debit was
 * an extra purchase). One read, at most one write; no "No" is kept. Returns how many closed. A deleted cost's row is left as it is.
 */
export async function settleFixedCostAlerts(db: Db, now: Date): Promise<number> {
  const rows = await db.values<[string, string, string, string | null, string]>(sql`
    select a.kind, a.dedupe_key, a.payload_json,
      (select max(t.booking_date) from transactions t where t.commitment_id = json_extract(a.payload_json, '$.commitmentId') and t.amount_cents < 0),
      (select json_group_array(-t.amount_cents) from transactions t where t.commitment_id = json_extract(a.payload_json, '$.commitmentId') and t.amount_cents < 0
        and t.booking_date between json_extract(a.payload_json, '$.windowFrom') and json_extract(a.payload_json, '$.windowTo'))
    from alerts a where a.acknowledged_at is null and a.kind in ('commitment_missing', 'commitment_price_rise')`);
  const done = rows.flatMap(([kind, key, json, newest, inWindow]) => {
    const p = JSON.parse(json) as { expectedDate?: unknown; fromCents?: unknown };
    const settled = kind === 'commitment_missing'
      ? typeof p.expectedDate === 'string' && newest != null && newest >= aliveSince(p.expectedDate)
      : (JSON.parse(inWindow) as number[]).some((cents) => isAboutRecorded(Number(p.fromCents), cents));
    return settled ? [key] : [];
  });
  await closeAlerts(db, done, now);
  return done.length;
}
