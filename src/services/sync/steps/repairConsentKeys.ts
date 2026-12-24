import { and, eq, gte, lt, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { alerts } from '@/data/schema';
import { listConnections } from '@/data/repos/bankConnections';
import { getSetting, setSetting } from '@/data/repos/settings';
import { addDays, amsterdamDay, consentDay, daysBetween } from '@/lib/dateMath';

const MARKER = 'alerts.consentKeys.v1';

/**
 * C10: the consent alert's key names the consent's end date (`bank_session_expiring:<id>:<end>:<step>`); before, a connection's
 * first consent silenced every later one. Once: an old row (`…:<id>:<step>`) about the consent that runs now gets the new key, so
 * that it is not announced a second time. One about an earlier consent keeps its old key, which nothing reads.
 */
export async function repairConsentKeys(db: Db, now: Date): Promise<void> {
  if ((await getSetting<string>(db, MARKER)) === 'done') return;
  const old = (await db.select({ id: alerts.id, key: alerts.dedupeKey, json: alerts.payloadJson, at: alerts.createdAt }).from(alerts)
    .where(and(gte(alerts.dedupeKey, 'bank_session_expiring:'), lt(alerts.dedupeKey, 'bank_session_expiring;')))).filter((a) => /^bank_session_expiring:\d+:(0|3|14)$/.test(a.key));
  const banks = old.length ? await listConnections(db, now) : [];
  for (const a of old) {
    const [, id, step] = a.key.split(':');
    const bank = banks.find((c) => c.id === Number(id));
    if (!bank) continue;
    const end = consentDay(bank.validUntil);
    // "Ends in 12 days" says which end it meant (a day off either way: it was once read in UTC); "has ended" is this consent's when it has ended now.
    const said = addDays(amsterdamDay(new Date(a.at)), Number((JSON.parse(a.json) as { days?: unknown }).days));
    const mine = step === '0' ? bank.status === 'expired' : Math.abs(daysBetween(said, end)) <= 1;
    const key = `bank_session_expiring:${id}:${end}:${step}`;
    if (mine) await db.update(alerts).set({ dedupeKey: key }).where(and(eq(alerts.id, a.id), sql`not exists (select 1 from ${alerts} b where b.dedupe_key = ${key})`));
  }
  await setSetting(db, MARKER, 'done');
}
