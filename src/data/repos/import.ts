import { and, eq, isNull, lt, or, sql } from 'drizzle-orm';
import { statementKeys } from '@/normalise/statementKeys';
import { schema } from '../schema';
import type { Db } from '../db';
import { getClock } from '@/lib/clock';

export type NewTransaction = typeof schema.transactions.$inferInsert;

// SQLite binds one variable per column; transactions has ~25 columns, so 25 rows stay far below the limit.
const CHUNK = 25;
const chunks = <T,>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

// One account per IBAN: a re-import updates the balance, a new IBAN gets a "Rekening •••• 1234" name the
// owner can change in Settings. A file without a balance says up to which day the account is known, but never in place of the day of a balance.
export async function upsertAccount(db: Db, a: { iban: string; provider: string; currency: string; balanceCents?: number | null; balanceAsOf?: string | null }): Promise<number> {
  const [row] = await db.select({ id: schema.accounts.id }).from(schema.accounts).where(eq(schema.accounts.iban, a.iban));
  if (row) {
    if (a.balanceCents != null) await db.update(schema.accounts).set({ balanceCents: a.balanceCents, balanceAsOf: a.balanceAsOf ?? null }).where(eq(schema.accounts.id, row.id));
    else if (a.balanceAsOf) await db.update(schema.accounts).set({ balanceAsOf: a.balanceAsOf }).where(and(eq(schema.accounts.id, row.id), isNull(schema.accounts.balanceCents), or(isNull(schema.accounts.balanceAsOf), lt(schema.accounts.balanceAsOf, a.balanceAsOf))));
    return row.id;
  }
  const [ins] = await db
    .insert(schema.accounts)
    .values({ iban: a.iban, provider: a.provider, currency: a.currency, name: `Rekening •••• ${a.iban.slice(-4)}`, role: 'current', inBudget: 1, balanceCents: a.balanceCents ?? null, balanceAsOf: a.balanceAsOf ?? null, createdAt: getClock()().toISOString() })
    .returning({ id: schema.accounts.id });
  return ins.id;
}

/** The day of the newest row of the bank, per IBAN that has one. */
export async function newestBankDays(db: Db): Promise<Map<string, string>> {
  const rows = await db.values<[string, string | null]>(sql`select a.iban, (select t.booking_date from transactions t where t.account_id = a.id and t.source <> 'manual' order by t.booking_date desc limit 1) from accounts a where a.iban is not null`);
  return new Map((rows as unknown as [string, string | null][]).flatMap(([iban, day]) => (day ? [[iban, day] as const] : [])));
}

// INSERT OR IGNORE on dedupe_hash: re-importing the same statement inserts nothing. Returns the new ids.
// No db.transaction (src/data/demo/seed.ts explains the driver trap); each chunk is atomic on its own and a
// re-run after an interruption simply ignores what already landed.
export async function insertTransactions(db: Db, rows: NewTransaction[]): Promise<{ inserted: number[]; ignored: number }> {
  const inserted: number[] = [];
  for (const chunk of chunks(rows, CHUNK)) {
    const res = await db.insert(schema.transactions).values(chunk).onConflictDoNothing({ target: schema.transactions.dedupeHash }).returning({ id: schema.transactions.id });
    inserted.push(...res.map((r) => r.id));
  }
  return { inserted, ignored: rows.length - inserted.length };
}

// One sync_runs row per import or fetch (Settings → Diagnose reads them): `job` is the source.
export async function recordSyncRun(db: Db, r: { source: string /* a receipt source id, or camt / bank / bank:<iban> / mail */; startedAt: string; finishedAt: string; ok: boolean; newCount: number; dupCount: number; error?: string }): Promise<void> {
  await db.insert(schema.syncRuns).values({ job: r.source, startedAt: r.startedAt, finishedAt: r.finishedAt, status: r.ok ? 'ok' : 'error', inserted: r.newCount, skipped: r.dupCount, error: r.error ?? null });
}

/**
 * Rows imported before the statement keys (Oct 2026) still carry the old hash, so the same days imported again (or in
 * the other format) would land twice. Once, before an import: each account's old rows, oldest first, get the keys the
 * import now gives (statementKeys). A key another row already holds marks a duplicate the old hash let in; that row
 * keeps its old hash rather than be dropped.
 */
export async function rekeyLegacyRows(db: Db): Promise<number> {
  const rows = (await db.values<[number, string, string, string | null, number, string]>(sql`select t.id, a.iban, t.booking_date, t.value_date, t.amount_cents, t.description_raw
    from transactions t join accounts a on a.id = t.account_id where t.source = 'camt' and a.iban is not null and t.dedupe_hash not like 'stmt:%' and t.dedupe_hash not like 'demo-%' order by t.id`)) as unknown as [number, string, string, string | null, number, string][];
  if (!rows.length) return 0;
  const byIban = new Map<string, typeof rows>();
  for (const r of rows) byIban.set(r[1], [...(byIban.get(r[1]) ?? []), r]);
  let n = 0;
  for (const list of byIban.values()) {
    const keys = statementKeys(list.map(([, iban, bookingDate, valueDate, amountCents, descriptionRaw]) => ({ iban, bookingDate, valueDate, amountCents, descriptionRaw, currency: 'EUR', counterpartyName: null, counterpartyIban: null, externalRef: null, needsReview: false })));
    for (const [i, r] of list.entries()) {
      await db.run(sql`update or ignore transactions set dedupe_hash = ${keys[i]} where id = ${r[0]}`);
      n++;
    }
  }
  return n;
}
